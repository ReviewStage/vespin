import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { type AnyContractRouter, ProcedureContract } from "@orpc/contract";
import { Database } from "@repo/database/core/query";
import { LATER_SUBJECT as STORED_SUBJECT } from "@repo/database/later-vocabulary";
import { createAgent } from "@repo/database/models/agent-store";
import { DESCRIPTION_REVISION, listRevisions } from "@repo/database/models/description-revisions";
import { listLaterItems, putLaterItem } from "@repo/database/models/later-items";
import { listRepositoryPins } from "@repo/database/models/repository-pin-store";
import { listTaskSections } from "@repo/database/models/task-section-store";
import { readTask } from "@repo/database/models/task-store";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { fakeWorkspaceSeams, getTestDB, openWorkspace, startTask } from "@repo/database/testing";
import { HOSTED_API_ERROR, IDEMPOTENCY_KEY } from "@repo/features";
import { hostedContract } from "@repo/features/contract";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { TASK_SECTION_WRITE } from "@repo/features/task-section-wire";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { Clock, type Context, Duration, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { sessionSandboxesLayer } from "../agents/session-sandboxes.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { repositoryPinsProcedures } from "../github/repository-pins-procedures.js";
import { laterProcedures } from "../later/later-procedures.js";
import type { WebServices } from "../runtime.js";
import { saveNotes } from "../tasks/description-notes.js";
import { taskSectionsProcedures } from "../tasks/task-sections-procedures.js";
import { tasksProcedures } from "../tasks/tasks-procedures.js";
import { fakeGitHub, GITHUB_APP_WITH_TOKENS, openTokenMember } from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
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

const chatMessage = (userId: string) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, { name: "Release" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: "# Release\n",
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    const agentId = Option.getOrThrow(started).agent.id;
    const chatId = randomUUID();

    const [message] = yield* (yield* Database)
      .insert(inboxMessage)
      .values({
        agentId,
        chatId,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        authorName: "Manager",
        text: "Tag it v2?",
        clientKey: randomUUID(),
        createdAt: new Date(yield* Clock.currentTimeMillis),
      })
      .returning({ id: inboxMessage.id });

    return {
      subject: { kind: LATER_SUBJECT.MESSAGE, agentId, chatId },
      messageId: message?.id ?? "",
    };
  });

const savedLater = (userId: string) =>
  Effect.gen(function* () {
    const { messageId } = yield* chatMessage(userId);
    const subject = { kind: STORED_SUBJECT.MESSAGE, messageId };

    return (yield* putLaterItem(userId, subject, null)).id;
  });

const laterOf = (userId: string) => listLaterItems(userId);

const revisionsOf = (userId: string, taskId: string) =>
  Effect.map(listRevisions(userId, taskId), ({ revisions }) => revisions.length);

const COVERED = {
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
      Effect.map(chatMessage(userId), ({ subject }) => ({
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
  agents: ["change", "remindThread", "doneThread"],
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
        ),
      ),
    );

    const resolveUserId = (incoming: Request) =>
      Effect.succeed(
        incoming.headers.get("authorization") === BEARER ? Option.some(userId) : Option.none(),
      );

    const handle = hostedFetchAsClient({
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

    // SAFETY: the keyed procedures yield the store, the clock, GitHub and analytics alone, which this context holds.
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
