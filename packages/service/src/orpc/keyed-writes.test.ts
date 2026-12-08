import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { type AnyContractRouter, ProcedureContract } from "@orpc/contract";
import { Database } from "@repo/database/core/query";
import { LATER_SUBJECT as STORED_SUBJECT } from "@repo/database/later-vocabulary";
import { readAgent } from "@repo/database/models/agent-store";
import { DESCRIPTION_REVISION, listRevisions } from "@repo/database/models/description-revisions";
import { listLaterItems, putLaterItem } from "@repo/database/models/later-items";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { listRepositoryPins } from "@repo/database/models/repository-pin-store";
import { listTaskSections } from "@repo/database/models/task-section-store";
import { readTask } from "@repo/database/models/task-store";
import { readThreadMarks, type ThreadReadMark } from "@repo/database/models/thread-reads";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import {
  fakeWorkspaceSeams,
  getTestDB,
  openManagerAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import { HOSTED_API_ERROR, IDEMPOTENCY_KEY } from "@repo/features";
import { hostedContract } from "@repo/features/contract";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { TASK_SECTION_WRITE } from "@repo/features/task-section-wire";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, type Context, Duration, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { agentsProcedures } from "../agents/agents-procedures.js";
import { sessionSandboxesLayer } from "../agents/session-sandboxes.js";
import { AgentSandbox } from "../agents/terminal/agent-sandbox.js";
import { HostedEnvironment } from "../environment.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { repositoryPinsProcedures } from "../github/repository-pins-procedures.js";
import { laterProcedures } from "../later/later-procedures.js";
import type { WebServices } from "../runtime.js";
import { saveNotes } from "../tasks/description-notes.js";
import { taskSectionsProcedures } from "../tasks/task-sections-procedures.js";
import { tasksProcedures } from "../tasks/tasks-procedures.js";
import { fakeGitHub, GITHUB_APP_WITH_TOKENS, openTokenMember } from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { RIG_ENVIRONMENT } from "../testing/runner-rig.js";
import { keepAwakeDetached } from "../testing/session-sandboxes-fake.js";
import { added } from "../testing/task-contents.js";

const ORIGIN = "https://app.test";
const BEARER = "Bearer member";
const ANALYTICS = recordingProductAnalytics();

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

interface Asked {
  readonly method: string;
  readonly path: string;
  readonly body: WireBoundaryInput;
}

interface KeyedCall {
  readonly asked: Asked;
  readonly landed: Effect.Effect<boolean, unknown, Database | SqlClient.SqlClient>;
}

type KeyedRow = (
  userId: string,
) => Effect.Effect<KeyedCall, unknown, Database | SqlClient.SqlClient>;

const DEVELOPER = { actor: DESCRIPTION_ACTOR.DEVELOPER } as const;

const describedTwice = (userId: string) =>
  Effect.gen(function* () {
    const { id: taskId } = yield* startTask(userId, { name: "Teammate invitations" });

    yield* Effect.forEach(
      [
        ["Context", "Only admins can invite."],
        ["Goal", "Members invite by email."],
      ] as const,
      ([heading, text]) =>
        Effect.andThen(
          saveNotes({ userId, taskId }, [added(heading, text)], DEVELOPER),
          TestClock.adjust(Duration.millis(DESCRIPTION_REVISION.JOIN_WITHIN_MS + 1)),
        ),
      { discard: true },
    );

    return taskId;
  });

const revisionsOf = (userId: string, taskId: string) =>
  Effect.map(listRevisions(userId, taskId), ({ revisions }) => revisions.length);

const chatted = (userId: string) =>
  Effect.gen(function* () {
    const manager = yield* openManagerAgent(userId);
    const root = randomUUID();

    yield* writeManagerChatMessage(userId, {
      agentId: manager.id,
      id: root,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Ada",
      text: "Cut the release?",
      attachments: [],
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: new Date(yield* Clock.currentTimeMillis),
    });

    const marked = (stands: (mark: ThreadReadMark) => boolean) =>
      Effect.map(
        readThreadMarks(userId, THREAD_KIND.MANAGER_CHAT, [
          { agentId: manager.id, threadId: root },
        ]),
        (marks) => marks.some(stands),
      );

    const [message] = yield* (yield* Database)
      .select({ id: inboxMessage.id })
      .from(inboxMessage)
      .where(eq(inboxMessage.chatId, root));

    return {
      path: `/api/agents/${manager.id}/chat-threads/${root}`,
      marked,
      subject: { kind: LATER_SUBJECT.MESSAGE, agentId: manager.id, chatId: root },
      messageId: message?.id ?? "",
    };
  });

const laterOf = (userId: string) => listLaterItems(userId);

const savedLater = (userId: string) =>
  Effect.gen(function* () {
    const { messageId } = yield* chatted(userId);
    const subject = { kind: STORED_SUBJECT.MESSAGE, messageId };

    return (yield* putLaterItem(userId, subject, null)).id;
  });

const COVERED = {
  agents: {
    change: (userId) =>
      Effect.gen(function* () {
        const { id } = yield* openManagerAgent(userId);

        return {
          asked: { method: "PATCH", path: `/api/agents/${id}`, body: { title: "Release" } },
          landed: Effect.map(readAgent(userId, id), (read) =>
            Option.exists(read, (stored) => stored.title === "Release"),
          ),
        };
      }),
    remindThread: (userId) =>
      Effect.gen(function* () {
        const { path } = yield* chatted(userId);
        const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(1));

        return {
          asked: { method: "PUT", path: `${path}/remind`, body: { until } },
          landed: Effect.map(laterOf(userId), (items) =>
            items.some((item) => item.remindAt?.getTime() === until),
          ),
        };
      }),
    doneThread: (userId) =>
      Effect.gen(function* () {
        const { path, marked } = yield* chatted(userId);

        return {
          asked: { method: "PUT", path: `${path}/done`, body: { done: true } },
          landed: marked((mark) => mark.doneThrough !== null),
        };
      }),
  },
  tasks: {
    create: (userId) =>
      Effect.gen(function* () {
        const workspaceId = yield* openWorkspace(userId);
        const id = randomUUID();

        return {
          asked: { method: "POST", path: "/api/tasks", body: { id, workspaceId, name: "Invites" } },
          landed: Effect.map(readTask(userId, id), Option.isSome),
        };
      }),
    update: (userId) =>
      Effect.gen(function* () {
        const { id } = yield* startTask(userId, { name: "Invites" });

        return {
          asked: { method: "PATCH", path: `/api/tasks/${id}`, body: { name: "Invitations" } },
          landed: Effect.map(readTask(userId, id), (read) =>
            Option.exists(read, (stored) => stored.task.name === "Invitations"),
          ),
        };
      }),
    editDescription: (userId) =>
      Effect.gen(function* () {
        const taskId = yield* describedTwice(userId);
        const before = yield* revisionsOf(userId, taskId);
        const stored = yield* readTask(userId, taskId);
        const base = Option.getOrThrow(stored).text;
        yield* TestClock.adjust(Duration.millis(DESCRIPTION_REVISION.JOIN_WITHIN_MS + 1));

        return {
          asked: {
            method: "POST",
            path: `/api/tasks/${taskId}/description`,
            body: { description: { base, value: `${base}\n\nInvites expire.` } },
          },
          landed: Effect.map(revisionsOf(userId, taskId), (after) => after > before),
        };
      }),
    restoreDescription: (userId) =>
      Effect.gen(function* () {
        const taskId = yield* describedTwice(userId);
        const before = yield* revisionsOf(userId, taskId);
        yield* TestClock.adjust(Duration.millis(DESCRIPTION_REVISION.JOIN_WITHIN_MS + 1));

        return {
          asked: {
            method: "POST",
            path: `/api/tasks/${taskId}/description/revisions/1/restore`,
            body: undefined,
          },
          landed: Effect.map(revisionsOf(userId, taskId), (after) => after > before),
        };
      }),
  },
  taskSections: {
    write: (userId) =>
      Effect.gen(function* () {
        const workspaceId = yield* openWorkspace(userId);
        const id = randomUUID();

        return {
          asked: {
            method: "PUT",
            path: "/api/task-sections",
            body: { kind: TASK_SECTION_WRITE.CREATE, id, workspaceId, title: "Launch" },
          },
          landed: Effect.map(listTaskSections(userId), ({ sections }) =>
            sections.some((section) => section.id === id),
          ),
        };
      }),
  },
  later: {
    put: (userId) =>
      Effect.map(chatted(userId), ({ subject }) => ({
        asked: { method: "PUT", path: "/api/later", body: { subject, remindAt: null } },
        landed: Effect.map(laterOf(userId), (items) => items.length > 0),
      })),
    change: (userId) =>
      Effect.map(savedLater(userId), (id) => ({
        asked: { method: "PATCH", path: `/api/later/${id}`, body: { completed: true } },
        landed: Effect.map(laterOf(userId), (items) =>
          items.some((item) => item.completedAt !== null),
        ),
      })),
    remove: (userId) =>
      Effect.map(savedLater(userId), (id) => ({
        asked: { method: "DELETE", path: `/api/later/${id}`, body: undefined },
        landed: Effect.map(laterOf(userId), (items) => items.length === 0),
      })),
  },
  repositoryPins: {
    set: (userId) =>
      Effect.succeed({
        asked: {
          method: "PUT",
          path: "/api/repository-pins",
          body: { repository: "acme/relay", pinned: true },
        },
        landed: Effect.map(listRepositoryPins(userId), (pins) => pins.length > 0),
      }),
  },
} satisfies Record<string, Record<string, KeyedRow>>;

const NOT_YET_COVERED = {
  inbox: [
    "answer",
    "close",
    "takeBack",
    "markItemRead",
    "markItemUnread",
    "markItemReadMark",
    "remindItem",
    "snoozeItem",
    "markAllRead",
  ],
} satisfies Record<string, readonly string[]>;

function keyedIn(
  node: AnyContractRouter,
  group: string | undefined,
): readonly (readonly string[])[] {
  return Object.entries(node).flatMap(([name, value]) => {
    if (value instanceof ProcedureContract) {
      const keyed = HOSTED_API_ERROR.ALREADY_WRITTEN in value["~orpc"].errorMap;

      return keyed && group !== undefined ? [[group, name]] : [];
    }

    return keyedIn(value, name);
  });
}

const byName = (one: readonly string[], other: readonly string[]): number => {
  const at = one.findIndex((part, index) => part !== other[index]);

  if (at === -1) return one.length - other.length;

  return (one[at] ?? "") < (other[at] ?? "") ? -1 : 1;
};

const receiptLost = (sql: SqlClient.SqlClient) =>
  Effect.andThen(
    sql.unsafe(`
      CREATE OR REPLACE FUNCTION receipt_lost() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'the receipt was lost'; END;
      $$ LANGUAGE plpgsql`),
    sql.unsafe(
      "CREATE TRIGGER receipt_lost BEFORE INSERT ON write_receipt FOR EACH ROW EXECUTE FUNCTION receipt_lost()",
    ),
  );

const receiptFound = (sql: SqlClient.SqlClient) =>
  sql.unsafe("DROP TRIGGER receipt_lost ON write_receipt");

const sending = (userId: string) =>
  Effect.gen(function* () {
    const github = fakeGitHub(() => Response.json({}, { status: 404 }), GITHUB_APP_WITH_TOKENS);

    const services = yield* Effect.context<never>().pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          github.layer,
          ANALYTICS.layer,
          Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
        ),
      ),
    );

    const resolveUserId = (incoming: Request) =>
      Effect.succeed(
        incoming.headers.get("authorization") === BEARER ? Option.some(userId) : Option.none(),
      );

    const handle = hostedFetchAsClient({
      agents: agentsProcedures({
        resolveUserId,
        sandbox: Layer.effect(AgentSandbox, Effect.die("a keyed write reaches no sandbox")),
        sessionSandboxes: sessionSandboxesLayer,
        keepAwake: keepAwakeDetached,
      }),
      tasks: tasksProcedures({
        resolveUserId,
        sessionSandboxes: sessionSandboxesLayer,
        keepAwake: keepAwakeDetached,
        workspaces: yield* fakeWorkspaceSeams,
      }),
      taskSections: taskSectionsProcedures({ resolveUserId }),
      repositoryPins: repositoryPinsProcedures({ resolveUserId }),
      later: laterProcedures({ resolveUserId }),
    });

    // SAFETY: the keyed procedures yield the store, the clock, the environment, GitHub and analytics alone, which this context holds.
    const webServices = services as Context.Context<WebServices>;

    return (asked: Asked, key: string) =>
      Effect.promise(async (): Promise<Answer> => {
        const response = await handle(
          new Request(new URL(asked.path, ORIGIN), {
            method: asked.method,
            headers: {
              authorization: BEARER,
              [IDEMPOTENCY_KEY.HEADER]: key,
              ...(asked.body === undefined ? undefined : { "content-type": "application/json" }),
            },
            ...(asked.body === undefined ? undefined : { body: JSON.stringify(asked.body) }),
          }),
          webServices,
        );

        return { status: response.status, body: JSON.parse(await response.text()) };
      });
  });

const rowsOf = (rows: Readonly<Record<string, KeyedRow>>) => Object.entries(rows);

const succeeded = (answer: Answer) => answer.status >= 200 && answer.status < 300;

it("every procedure that refuses a write already taken keeps its receipt with its write", () => {
  const declared = [...keyedIn(hostedContract, undefined)].sort(byName);

  const listed = [
    ...Object.entries(COVERED).flatMap(([group, rows]) =>
      Object.keys(rows).map((name) => [group, name]),
    ),
    ...Object.entries(NOT_YET_COVERED).flatMap(([group, names]) =>
      names.map((name) => [group, name]),
    ),
  ].sort(byName);

  assert.deepEqual(listed, declared);
});

it.layer(getTestDB())("a keyed write whose receipt is lost", (it) => {
  it.effect.each(
    Object.entries(COVERED).flatMap(([group, rows]) =>
      rowsOf(rows).map(([name, row]) => ({ procedure: `${group}.${name}`, row })),
    ),
  )("$procedure is undone with it, so its replay writes it once", ({ row }) =>
    Effect.gen(function* () {
      const userId = yield* openTokenMember();
      const { asked, landed } = yield* row(userId);
      const send = yield* sending(userId);
      const sql = yield* SqlClient.SqlClient;
      const key = randomUUID();

      yield* receiptLost(sql);
      const lost = yield* send(asked, key);
      yield* receiptFound(sql);
      const landedLost = yield* landed;
      const replayed = yield* send(asked, key);
      const landedReplayed = yield* landed;
      const again = yield* send(asked, key);

      assert.ok(!succeeded(lost), `answered ${lost.status} with its receipt lost`);
      assert.equal(landedLost, false);
      assert.ok(succeeded(replayed), `answered ${replayed.status} on its replay`);
      assert.equal(landedReplayed, true);
      assert.deepEqual(again, { status: 409, body: { error: HOSTED_API_ERROR.ALREADY_WRITTEN } });
    }),
  );
});
