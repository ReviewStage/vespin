import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { type AnyContractRouter, ProcedureContract } from "@orpc/contract";
import { Database, WriteReceiptTaken } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { LATER_SUBJECT as STORED_SUBJECT } from "@repo/database/later-vocabulary";
import { readAgent } from "@repo/database/models/agent-store";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { DESCRIPTION_REVISION } from "@repo/database/models/description-revisions";
import { listLaterItems, putLaterItem } from "@repo/database/models/later-items";
import {
  LIVE_ACTIVITY_TOKEN,
  registerLiveActivityToken,
} from "@repo/database/models/live-activity-store";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { registerPushDevice } from "@repo/database/models/push-device-store";
import { listRepositoryPins } from "@repo/database/models/repository-pin-store";
import { listTaskSections } from "@repo/database/models/task-section-store";
import { createTaskCommitted, listTasks, readTask } from "@repo/database/models/task-store";
import { readThreadMarks, type ThreadReadMark } from "@repo/database/models/thread-reads";
import {
  KeyedWrite,
  RECEIPT_CLAIM,
  type ReceiptClaim,
  withWriteReceipt,
} from "@repo/database/models/write-receipts";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  fakeWorkspaceSeams,
  getTestDB,
  openAgentOnOwnTask,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH, IDEMPOTENCY_KEY } from "@repo/features";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { hostedContract } from "@repo/features/contract";
import {
  INBOX_REPLY,
  INBOX_SETTLED_REASON,
  INBOX_STATUS,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { TASK_SECTION_WRITE } from "@repo/features/task-section-wire";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import { TURN_ORIGIN, TURN_STATUS, type WireBoundaryInput } from "@repo/wire";
import { eq } from "drizzle-orm";
import {
  Clock,
  type Context,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Ref,
  Result,
} from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { agentsProcedures } from "../agents/agents-procedures.js";
import { sessionSandboxesLayer } from "../agents/session-sandboxes.js";
import { AgentSandbox } from "../agents/terminal/agent-sandbox.js";
import { HostedEnvironment } from "../environment.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { repositoryPinsProcedures } from "../github/repository-pins-procedures.js";
import { inboxProcedures } from "../inbox/inbox-procedures.js";
import {
  acknowledgeInboxItem,
  markInboxItemRead,
  markInboxItemUnread,
  readInboxItem,
} from "../inbox/inbox-store.js";
import { laterProcedures } from "../later/later-procedures.js";
import { taskHistoryServed } from "../live/reads/task-history.js";
import { APNS_PUSH_TYPE, type ApnsSender } from "../push/apns.js";
import { LIVE_ACTIVITY_CAUSE, refreshLiveActivity } from "../push/live-activities.js";
import type { WebServices } from "../runtime.js";
import { saveNotes } from "../tasks/description-notes.js";
import { taskSectionsProcedures } from "../tasks/task-sections-procedures.js";
import { tasksProcedures } from "../tasks/tasks-procedures.js";
import { fakeAgentSessions } from "../testing/agents-app-support.js";
import { recordingApnsSender } from "../testing/apns-fake.js";
import { fakeGitHub, GITHUB_APP_WITH_TOKENS, openTokenMember } from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { harnessFor, scriptedHarnessLayer } from "../testing/native-harness-fake.js";
import { RIG_ENVIRONMENT } from "../testing/runner-rig.js";
import { keepAwakeDetached } from "../testing/session-sandboxes-fake.js";
import { added } from "../testing/task-contents.js";

const ORIGIN = "https://app.test";
const BEARER = "Bearer member";
const ANALYTICS = recordingProductAnalytics();
const SESSIONS = fakeAgentSessions();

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

const CHIEF_OF_STAFF_CHOICE = {
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
};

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
  Effect.map(
    taskHistoryServed.read({ userId, input: { id: taskId } }),
    ({ revisions }) => revisions.length,
  );

const chatted = (userId: string) =>
  Effect.gen(function* () {
    const manager = yield* openManagerAgent(userId);
    const root = randomUUID();

    yield* writeManagerChatMessage(yield* memberDb(userId), {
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
      manager,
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

    return (yield* putLaterItem(yield* memberDb(userId), subject, null)).id;
  });

const posted = (userId: string, needsReply = false) =>
  Effect.gen(function* () {
    const workspaceId = yield* openWorkspace(userId);
    const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
    const id = yield* openInboxItem(userId, workspaceId, null, agentId, needsReply);

    const stands = (holds: (item: InboxItem) => boolean) =>
      Effect.map(
        Effect.flatMap(memberDb(userId), (db) => readInboxItem(db, id)),
        (read) => Option.exists(read, (stored) => holds(stored.item)),
      );

    return { id, agentId, workspaceId, path: `/api/inbox/${id}`, stands };
  });

const reminded = (userId: string, step: string) =>
  Effect.gen(function* () {
    const { path, stands } = yield* posted(userId);
    const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(1));

    return {
      asked: { method: "PUT", path: `${path}/${step}`, body: { until } },
      landed: stands((item) => item.remindAt === until),
    };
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
          landed: Effect.map(readTask(yield* memberDb(userId), id), Option.isSome),
        };
      }),
    update: (userId) =>
      Effect.gen(function* () {
        const { id } = yield* startTask(userId, { name: "Invites" });

        return {
          asked: { method: "PATCH", path: `/api/tasks/${id}`, body: { name: "Invitations" } },
          landed: Effect.map(readTask(yield* memberDb(userId), id), (read) =>
            Option.exists(read, (stored) => stored.task.name === "Invitations"),
          ),
        };
      }),
    editDescription: (userId) =>
      Effect.gen(function* () {
        const taskId = yield* describedTwice(userId);
        const before = yield* revisionsOf(userId, taskId);
        const stored = yield* readTask(yield* memberDb(userId), taskId);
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
  inbox: {
    answer: (userId) =>
      Effect.gen(function* () {
        const { path, stands } = yield* posted(userId);

        return {
          asked: {
            method: "POST",
            path,
            body: { revision: 1, reply: INBOX_REPLY.ACKNOWLEDGED, clientKey: randomUUID() },
          },
          landed: stands((item) => item.status === INBOX_STATUS.ANSWERED),
        };
      }),
    close: (userId) =>
      Effect.gen(function* () {
        const { path, stands } = yield* posted(userId);

        return {
          asked: {
            method: "POST",
            path: `${path}/close`,
            body: { revision: 1, clientKey: randomUUID() },
          },
          landed: stands((item) => item.status === INBOX_STATUS.CLOSED),
        };
      }),
    handOff: (userId) =>
      Effect.gen(function* () {
        const { workspaceId, path, stands } = yield* posted(userId);
        yield* ensureChiefOfStaff({ userId, workspaceId }, CHIEF_OF_STAFF_CHOICE);

        return {
          asked: {
            method: "POST",
            path: `${path}/hand-off`,
            body: { revision: 1, clientKey: randomUUID() },
          },
          landed: stands((item) => item.closedReason === INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF),
        };
      }),
    takeBack: (userId) =>
      Effect.gen(function* () {
        const { id, path, stands } = yield* posted(userId);
        const clientKey = randomUUID();
        yield* acknowledgeInboxItem(yield* memberDb(userId), id, 1, clientKey);

        return {
          asked: { method: "POST", path: `${path}/take-back`, body: { clientKey } },
          landed: stands((item) => item.status === INBOX_STATUS.OPEN),
        };
      }),
    markItemRead: (userId) =>
      Effect.gen(function* () {
        const { id, path, stands } = yield* posted(userId);
        yield* markInboxItemUnread(yield* memberDb(userId), id);

        return {
          asked: { method: "PUT", path: `${path}/read`, body: undefined },
          landed: stands((item) => item.unread !== true),
        };
      }),
    markItemUnread: (userId) =>
      Effect.gen(function* () {
        const { id, path, stands } = yield* posted(userId);
        yield* markInboxItemRead(yield* memberDb(userId), id);

        return {
          asked: { method: "DELETE", path: `${path}/read`, body: undefined },
          landed: stands((item) => item.unread === true),
        };
      }),
    markItemReadMark: (userId) =>
      Effect.gen(function* () {
        const { id, path, stands } = yield* posted(userId);
        yield* markInboxItemUnread(yield* memberDb(userId), id);

        return {
          asked: { method: "PUT", path: `${path}/read-mark`, body: { readMark: READ_MARK.READ } },
          landed: stands((item) => item.unread !== true),
        };
      }),
    remindItem: (userId) => reminded(userId, "remind"),
    snoozeItem: (userId) => reminded(userId, "snooze"),
    markAllRead: (userId) =>
      Effect.gen(function* () {
        const { id, stands } = yield* posted(userId);
        yield* markInboxItemUnread(yield* memberDb(userId), id);

        return {
          asked: { method: "PUT", path: HOSTED_SERVICE_PATH.INBOX_READ, body: {} },
          landed: stands((item) => item.unread !== true),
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
          landed: Effect.map(listTaskSections(yield* memberDb(userId)), ({ sections }) =>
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
        landed: Effect.map(
          Effect.flatMap(memberDb(userId), listRepositoryPins),
          (pins) => pins.length > 0,
        ),
      }),
  },
} satisfies Record<string, Record<string, KeyedRow>>;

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
      `CREATE CONSTRAINT TRIGGER receipt_lost AFTER INSERT ON write_receipt
       DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION receipt_lost()`,
    ),
  );

const receiptFound = (sql: SqlClient.SqlClient) =>
  sql.unsafe("DROP TRIGGER receipt_lost ON write_receipt");

const keyTakenAfterRead = (sql: SqlClient.SqlClient) =>
  Effect.andThen(
    sql.unsafe(`
      CREATE OR REPLACE FUNCTION key_taken() RETURNS trigger AS $$
      BEGIN RETURN NULL; END;
      $$ LANGUAGE plpgsql`),
    sql.unsafe(
      "CREATE TRIGGER key_taken BEFORE INSERT ON write_receipt FOR EACH ROW EXECUTE FUNCTION key_taken()",
    ),
  );

const keyGivenBack = (sql: SqlClient.SqlClient) =>
  sql.unsafe("DROP TRIGGER key_taken ON write_receipt");

const ALREADY_WRITTEN: Answer = {
  status: 409,
  body: { error: HOSTED_API_ERROR.ALREADY_WRITTEN },
};

const sending = (
  userId: string,
  pushes: Layer.Layer<ApnsSender> | Layer.Layer<never> = Layer.empty,
) =>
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
          pushes,
          Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
          scriptedHarnessLayer((account) => SESSIONS.agentSessions(harnessFor(account))),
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
      inbox: inboxProcedures({ resolveUserId }),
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

  const listed = Object.entries(COVERED)
    .flatMap(([group, rows]) => Object.keys(rows).map((name) => [group, name]))
    .sort(byName);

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

it.layer(getTestDB())("a keyed write whose key another request takes after its read", (it) => {
  it.effect.each(
    Object.entries(COVERED).flatMap(([group, rows]) =>
      rowsOf(rows).map(([name, row]) => ({ procedure: `${group}.${name}`, row })),
    ),
  )("$procedure is answered as already written and writes nothing", ({ row }) =>
    Effect.gen(function* () {
      const userId = yield* openTokenMember();
      const { asked, landed } = yield* row(userId);
      const send = yield* sending(userId);
      const sql = yield* SqlClient.SqlClient;

      yield* keyTakenAfterRead(sql);
      const answer = yield* send(asked, randomUUID());
      yield* keyGivenBack(sql);

      expect(answer).toEqual(ALREADY_WRITTEN);
      expect(yield* landed).toBe(false);
    }),
  );
});

const underKey = <A, E, R>(userId: string, key: string, write: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Ref.make<ReceiptClaim>(RECEIPT_CLAIM.UNCLAIMED), (claim) =>
    Effect.provideService(write, KeyedWrite, {
      userId,
      key,
      keptMs: IDEMPOTENCY_KEY.RECEIPT_KEPT_MS,
      claim,
    }),
  );

const sentWhileFirstIsOpen = <E>(settled: Effect.Effect<void, E>) =>
  Effect.gen(function* () {
    const userId = yield* openTokenMember();
    const organizationId = yield* openWorkspace(userId);
    const key = randomUUID();
    const written = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    const db = yield* memberDb(userId);
    const create = createTaskCommitted(db, { organizationId, name: "Invites" });

    const held = withWriteReceipt(
      create.pipe(
        Effect.tap(() => Deferred.succeed(written, undefined)),
        Effect.tap(() => Deferred.await(release)),
        Effect.tap(() => settled),
      ),
    );

    const first = yield* Effect.forkChild(Effect.exit(underKey(userId, key, held)));
    yield* Deferred.await(written);
    const second = yield* Effect.forkChild(Effect.result(underKey(userId, key, create)));
    yield* Deferred.succeed(release, undefined);

    return {
      first: yield* Fiber.join(first),
      second: yield* Fiber.join(second),
      tasks: (yield* listTasks(db)).length,
    };
  });

it.layer(getTestDB())("a task created again under its key while the first is still open", (it) => {
  it.effect("is refused once the first commits, so there is one task", () =>
    Effect.gen(function* () {
      const { first, second, tasks } = yield* sentWhileFirstIsOpen(Effect.void);

      expect(Exit.isSuccess(first)).toBe(true);
      expect(second).toEqual(Result.fail(new WriteReceiptTaken()));
      expect(tasks).toBe(1);
    }),
  );

  it.effect("is written when the first rolls back, so there is one task", () =>
    Effect.gen(function* () {
      const { first, second, tasks } = yield* sentWhileFirstIsOpen(Effect.fail("the write failed"));

      expect(Exit.isFailure(first)).toBe(true);
      expect(Result.isSuccess(second)).toBe(true);
      expect(tasks).toBe(1);
    }),
  );
});

it.layer(getTestDB())("a keyed write that leaves nothing written", (it) => {
  it.effect("keeps no receipt when it finds nothing to write, so its replay is refused alike", () =>
    Effect.gen(function* () {
      const userId = yield* openTokenMember();
      const send = yield* sending(userId);
      const key = randomUUID();
      const asked = { method: "PUT", path: `/api/inbox/${randomUUID()}/read`, body: undefined };

      const first = yield* send(asked, key);
      const replayed = yield* send(asked, key);

      assert.deepEqual([first.status, replayed.status], [404, 404]);
    }),
  );

  it.effect(
    "gives back its receipt and refreshes its waiter's phone when its delivery undoes it, so its replay is taken again",
    () =>
      Effect.gen(function* () {
        const userId = yield* openTokenMember();
        const { agentId, path, stands } = yield* posted(userId, true);
        const phone = recordingApnsSender();
        const device = { token: randomUUID(), environment: PUSH_ENVIRONMENT.PRODUCTION };
        yield* registerPushDevice(yield* memberDb(userId), {
          ...device,
          bundleId: "dev.vespin.ios",
        });
        yield* registerLiveActivityToken(
          yield* memberDb(userId),
          device,
          LIVE_ACTIVITY_TOKEN.START,
          randomUUID(),
        );
        const send = yield* sending(userId, phone.layer);
        const key = randomUUID();

        const asked = {
          method: "POST",
          path: `${path}/close`,
          body: { revision: 1, clientKey: randomUUID(), text: "Not needed." },
        };

        const sql = yield* SqlClient.SqlClient;
        yield* sql`update "agent" set "archived_at" = now() where "id" = ${agentId}`;
        yield* sql.unsafe(`
        CREATE OR REPLACE FUNCTION delivery_lost() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'the delivery was lost'; END;
        $$ LANGUAGE plpgsql`);
        yield* sql.unsafe(
          "CREATE TRIGGER delivery_lost BEFORE UPDATE ON agent FOR EACH ROW EXECUTE FUNCTION delivery_lost()",
        );
        const first = yield* send(asked, key);
        yield* sql.unsafe("DROP TRIGGER delivery_lost ON agent");
        const reopened = yield* stands((item) => item.status === INBOX_STATUS.OPEN);
        const refreshed = phone.sent.map((push) => push.payload.aps.badge);
        const replayed = yield* send(asked, key);

        assert.ok(!succeeded(first), `answered ${first.status} with its delivery failed`);
        assert.equal(reopened, true);
        expect(refreshed).toEqual([1]);
        assert.notDeepEqual(replayed, {
          status: 409,
          body: { error: HOSTED_API_ERROR.ALREADY_WRITTEN },
        });
      }),
  );
});

it.layer(getTestDB())("a reminder on a Manager's thread that holds a waiting ask", (it) => {
  it.effect("takes the ask off its member's live activity, and clearing it puts the ask back", () =>
    Effect.gen(function* () {
      const userId = yield* openTokenMember();
      const { manager, messageId, path } = yield* chatted(userId);
      const itemId = yield* openInboxItem(userId, manager.organizationId, null, manager.id, true);
      const db = yield* Database;
      yield* db.update(inboxMessage).set({ itemId }).where(eq(inboxMessage.id, messageId));
      yield* db
        .update(inboxItem)
        .set({ openAskMessageId: messageId })
        .where(eq(inboxItem.id, itemId));

      const now = new Date(yield* Clock.currentTimeMillis);
      yield* db.insert(turns).values({
        userId,
        conversationId: manager.conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.RUNNING,
        queuedAt: now,
        startedAt: now,
      });

      const phone = recordingApnsSender();
      const device = { token: randomUUID(), environment: PUSH_ENVIRONMENT.PRODUCTION };
      yield* registerPushDevice(yield* memberDb(userId), { ...device, bundleId: "dev.vespin.ios" });
      yield* registerLiveActivityToken(
        yield* memberDb(userId),
        device,
        LIVE_ACTIVITY_TOKEN.START,
        randomUUID(),
      );

      yield* refreshLiveActivity(userId, LIVE_ACTIVITY_CAUSE.ASKED).pipe(
        Effect.provide(phone.layer),
      );

      yield* registerLiveActivityToken(
        yield* memberDb(userId),
        device,
        LIVE_ACTIVITY_TOKEN.ACTIVITY,
        randomUUID(),
      );

      const send = yield* sending(userId, phone.layer);

      const remind = (until: number | null) =>
        Effect.andThen(
          TestClock.adjust(Duration.minutes(1)),
          send({ method: "PUT", path: `${path}/remind`, body: { until } }, randomUUID()),
        );

      const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(1));
      const answers = [yield* remind(until), yield* remind(null)];

      expect(answers.map(succeeded)).toEqual([true, true]);
      expect(
        phone.sent
          .filter((push) => push.pushType === APNS_PUSH_TYPE.LIVE_ACTIVITY)
          .map((push) => push.payload.aps["content-state"]?.waiting),
      ).toEqual([1, 0, 1]);
    }),
  );
});
