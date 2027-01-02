import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { LATER_SUBJECT } from "@repo/database/later-vocabulary";
import { createAgent } from "@repo/database/models/agent-store";
import type { AttachmentBody } from "@repo/database/models/attachment-body";
import { createAutomation } from "@repo/database/models/automation-store";
import { listLaterItems, putLaterItem } from "@repo/database/models/later-items";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import { readReadState } from "@repo/database/models/read-state";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { inboxMessageAlias } from "@repo/database/schemas/inbox-message-alias";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { SyncListener } from "@repo/database/sync/listener";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openChiefOfStaff,
  openRunningTurn,
  openWorkspace,
  startTask,
  takeChatLine,
  updateTask,
} from "@repo/database/testing";
import { ACCOUNT_INBOX_REPOSITORYLESS } from "@repo/features/account-inbox-wire";
import {
  AGENT_ATTACHMENT_TYPE,
  type AgentAttachment,
  FROM_MESSAGE_HOW,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_SCOPE,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { inboxAttachmentOf } from "@repo/features/inbox-attachment-link";
import { inboxRowsOf } from "@repo/features/inbox-digest";
import { waitsOnReaderNow } from "@repo/features/inbox-list-model";
import {
  ACCOUNT_INBOX_READ,
  accountInboxOfLiveRows,
  INBOX_ITEMS_READ,
  inboxOfLiveRows,
  TASK_INBOX_READ,
} from "@repo/features/inbox-live";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_CURSOR_START,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
} from "@repo/features/inbox-wire";
import {
  acknowledgedNow,
  INBOX_SENDING,
  type InboxSending,
  inboxSendingDrawn,
} from "@repo/features/inbox-writes";
import { unreadThroughOf } from "@repo/features/read-mark";
import { TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import { TASK_STATUS } from "@repo/features/task-wire";
import { eq, inArray } from "drizzle-orm";
import {
  Clock,
  Duration,
  Effect,
  Record as EffectRecord,
  Layer,
  Option,
  Result,
  Schema,
} from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { cursorOf } from "../../http/held-read.js";
import {
  accountInboxTasks,
  accountWaitingItems,
  accountWaitingStamps,
  acknowledgeInboxItem,
  agentInboxItemOfKey,
  agentInboxItems,
  answerInboxAsk,
  closeInboxItem,
  INBOX_ASK_ANSWER,
  INBOX_POST_REFUSAL,
  type InboxAgent,
  type InboxItemWritten,
  inboxWaitingCount,
  markInboxItemRead,
  markInboxItemSeen,
  markInboxItemUnread,
  markInboxItemUnreadFrom,
  markInboxRead,
  memberAgentInboxItems,
  memberAgentInboxStamps,
  postInboxMessage,
  postInboxThread,
  readInboxAttachment,
  readInboxItem,
  readInboxItemHome,
  remindInboxItem,
  startInboxThread,
  taskInboxItems,
  withdrawInboxAnswer,
  withdrawInboxMessage,
  withdrawInboxThread,
} from "../../inbox/inbox-store.js";
import { accountInboxRead } from "../../live/reads/account-inbox.js";
import { inboxItemsRead } from "../../live/reads/inbox-items.js";
import { taskInboxRead } from "../../live/reads/scope-inbox.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { mostRowsReadOf } from "../../testing/live-statement.js";
import { changesSent, wakes } from "../../testing/sync-wakes.js";
import { accountInboxPast, agentInboxPast } from "./inbox-page.js";

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const openAgentIn = Effect.gen(function* () {
  const userId = yield* openUser;
  const task = yield* startTask(userId, { name: "Teammate invitations" });

  const started = yield* createAgent(userId, {
    taskId: task.id,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    repository: "acme/relay",
    descriptionSnapshot: "# Teammate invitations\n",
    prompt: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  assert.ok(Option.isSome(started));
  const agent = { userId, taskId: task.id, agentId: started.value.agent.id };

  return { agent, workspaceId: task.workspaceId };
});

const openAgent = Effect.map(openAgentIn, ({ agent }) => agent);

const TIED_AT = Date.parse("2026-10-15T09:00:00.123Z");

type InboxThreadPost = Parameters<typeof postInboxThread>[1];

const SETTINGS = {
  key: "branch-protection",
  title: "Require a review on main",
  body: "Turn on a required review for `main` in the repository's settings.",
  ask: { type: INBOX_ASK.DO, steps: [] },
  needsReply: false,
} as const satisfies InboxThreadPost;

const post = (agent: InboxAgent, write: InboxThreadPost = SETTINGS) =>
  Effect.map(postInboxThread(agent, write), Result.getOrThrow);

const openAskOf = (item: Pick<InboxItem, "thread">) =>
  item.thread?.find((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN)?.id ?? "";

const answerDone = (
  userId: string,
  item: Pick<InboxItem, "id" | "thread">,
  clientKey: string = randomUUID(),
  files?: readonly AgentAttachment[],
) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), (db) =>
      answerInboxAsk(db, item.id, {
        answers: { ask: openAskOf(item), reply: INBOX_REPLY.DONE },
        text: "",
        clientKey,
        files,
      }),
    ),
    Option.flatMap(({ item: answered, outcome, txid }) =>
      outcome === INBOX_ASK_ANSWER.TAKEN
        ? Option.some<InboxItemWritten>(txid === undefined ? answered : { ...answered, txid })
        : Option.none(),
    ),
  );

const answeringOf = (item: Pick<InboxItem, "thread">) =>
  item.thread?.find((message) => message.answers !== undefined);

const attached = (
  name: string,
  mediaType: AgentAttachment["mediaType"],
  bytes: Uint8Array,
): AgentAttachment => ({ name, mediaType, data: Buffer.from(bytes).toString("base64") });

const TRACE = new TextEncoder().encode("TypeError: invite is undefined\n");
const SHOT = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const openAutomation = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, { name: "Flaky tests" });
    yield* updateTask(userId, task.id, { organizationId: workspaceId });

    const made = yield* createAutomation(yield* memberDb(userId), {
      organizationId: task.workspaceId,
      repositories: task.repository === null ? [] : [task.repository],
      name: "Flaky-test sweep",
      scope: AUTOMATION_SCOPE.WORKSPACE,
      trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * 1-5", timezone: "UTC" },
      action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Fix the flakiest test." },
      guards: AUTOMATION_DEFAULT_GUARDS,
      nextRunAt: new Date("2026-10-15T09:00:00Z"),
      webhookSecretHash: null,
    });

    return Option.getOrThrow(made).id;
  });

const openRunAgentOf = (byAutomation: boolean) =>
  Effect.gen(function* () {
    const userId = yield* openUser;
    const workspaceId = yield* openWorkspace(userId);
    const automationId = byAutomation ? yield* openAutomation(userId, workspaceId) : undefined;

    const task = yield* createTask(userId, {
      organizationId: workspaceId,
      repository: "acme/relay",
    });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      automationId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: null,
      prompt: "Sweep the flaky tests.",
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    assert.ok(Option.isSome(started));
    const agent: InboxAgent = { userId, taskId: task.id, agentId: started.value.agent.id };

    return { agent, workspaceId, automationId };
  });

const openRunAgent = openRunAgentOf(false);

const runLive = <Row, Encoded>(statement: LiveStatement, schema: Schema.Codec<Row, Encoded>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql.unsafe(statement.sql, [...statement.params]);

    return yield* Schema.decodeUnknownEffect(Schema.Array(schema))(rows);
  });

const liveAnswerOf = (userId: string, readAt: number) =>
  Effect.gen(function* () {
    const parts = Option.getOrThrow(
      accountInboxRead.statements({
        userId,
        repositoryless: ACCOUNT_INBOX_REPOSITORYLESS.INCLUDE,
        outside: "",
        liveSince: String(readAt - TASK_LIVE_WINDOW_MILLIS),
        outsideCarried: "",
      }),
    );

    const { parts: declared } = ACCOUNT_INBOX_READ;

    return accountInboxOfLiveRows(
      {
        items: yield* runLive(parts.items, declared.items.row),
        taskless: yield* runLive(parts.taskless, declared.taskless.row),
        tasks: yield* runLive(parts.tasks, declared.tasks.row),
        automations: yield* runLive(parts.automations, declared.automations.row),
        failedRuns: yield* runLive(parts.failedRuns, declared.failedRuns.row),
      },
      readAt,
    );
  });

const accountItemIdsOf = (userId: string, since: number, settledSince: number) =>
  Effect.gen(function* () {
    const parts = Option.getOrThrow(
      inboxItemsRead.statements({
        userId,
        since: String(since),
        threads: "",
        settledFrom: "",
        settledSince: String(settledSince),
        threadsPaged: "",
      }),
    );

    const sql = yield* SqlClient.SqlClient;
    const rowsOf = (statement: LiveStatement) => sql.unsafe(statement.sql, [...statement.params]);

    const rows = yield* Schema.decodeUnknownEffect(INBOX_ITEMS_READ.rows)(
      yield* Effect.all({
        stamps: rowsOf(parts.stamps),
        items: rowsOf(parts.items),
        messages: rowsOf(parts.messages),
        files: rowsOf(parts.files),
      }),
    );

    return {
      stamps: rows.stamps.map((stamp) => stamp.id).toSorted(),
      items: inboxOfLiveRows(rows)
        .map((item) => item.id)
        .toSorted(),
    };
  });

const openChatThread = (agentId: string, rootId: string, replyId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const message = (id: string, threadRoot: string | null) => ({
      agentId,
      chatId: id,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      authorName: "Manager",
      text: "Which name should the invite email use?",
      threadRoot,
      clientKey: randomUUID(),
      createdAt: new Date("2026-11-29T20:00:00Z"),
    });

    yield* db.insert(inboxMessage).values(message(rootId, null));
    yield* db.insert(inboxMessage).values(message(replyId, rootId));
  });

const askStatusesOf = (agent: InboxAgent, key: string) =>
  Effect.map(agentInboxItemOfKey(agent, key), (found) => {
    const item = Option.getOrThrow(found);
    const asks = (item.thread ?? []).flatMap((message) => message.ask?.status ?? []);

    return { status: item.status, asks };
  });

const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("the inbox store", (it) => {
  it.effect(
    "a member's marks on an item are their own: read, unread, unread from a message, and a workspace read whole",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const outsider = yield* openUser;
        const first = yield* post(agent);
        const second = yield* post(agent, { ...SETTINGS, key: "second" });
        const elsewhere = yield* post((yield* openAgentIn).agent);
        const own = yield* memberDb(agent.userId);
        const theirs = yield* memberDb(teammate);

        const markOf = (db: typeof own, id: string) =>
          Effect.map(
            readReadState(db, { kind: READ_STATE_TARGET.INBOX_ITEM, id }),
            ({ readThrough, markedUnread }) => [readThrough?.getTime(), markedUnread],
          );

        const unreadOf = (db: typeof own) =>
          Effect.map(taskInboxItems(db, agent.taskId ?? ""), (items) =>
            items.filter(({ unread }) => unread).map(({ id }) => id),
          );

        const at = first.updatedAt;
        yield* markInboxItemRead(own, first.id);
        assert.deepEqual(yield* markOf(own, first.id), [at, false]);
        assert.deepEqual(yield* unreadOf(own), [second.id]);
        assert.deepEqual((yield* unreadOf(theirs)).toSorted(), [first.id, second.id].toSorted());

        yield* markInboxItemUnread(own, first.id);
        yield* markInboxItemSeen(own, first.id);
        assert.deepEqual(yield* markOf(own, first.id), [at, true], "a glance keeps it unread");
        yield* markInboxItemRead(own, first.id);
        yield* markInboxItemUnreadFrom(own, first.id, first.thread?.[0]?.id ?? "");
        const asked = first.thread?.[0]?.createdAt ?? 0;
        assert.deepEqual(yield* markOf(own, first.id), [unreadThroughOf(asked), true]);

        assert.equal((yield* markInboxRead(theirs, workspaceId)).marked, 2);
        assert.equal((yield* markInboxRead(theirs, workspaceId)).marked, 0, "nothing left");
        assert.deepEqual(yield* unreadOf(theirs), []);
        assert.deepEqual((yield* unreadOf(own)).toSorted(), [first.id, second.id].toSorted());

        const stranger = yield* memberDb(outsider);
        assert.equal(yield* markInboxItemRead(stranger, first.id), false);
        assert.equal(yield* markInboxItemUnread(stranger, first.id), false);
        assert.equal((yield* markInboxRead(stranger, undefined)).marked, 0);
        assert.deepEqual(yield* markOf(stranger, first.id), [undefined, false]);
        assert.deepEqual(yield* markOf(theirs, elsewhere.id), [undefined, false]);
      }),
  );

  it.effect("a thread withdrawn takes its marks, and one replied to keeps them", () =>
    Effect.gen(function* () {
      const agent = yield* openAgent;
      const db = yield* memberDb(agent.userId);
      const [withdrawn, replied] = [randomUUID(), randomUUID()];

      for (const id of [withdrawn, replied]) {
        yield* startInboxThread(db, agent, {
          id,
          title: "Ship it?",
          text: "Ship it?",
          clientKey: id,
        });
      }

      yield* postInboxMessage(db, replied, { text: "Wait", clientKey: randomUUID() });
      yield* markInboxItemUnread(db, withdrawn);
      yield* markInboxItemUnread(db, replied);

      const markedUnread = Effect.forEach([withdrawn, replied], (id) =>
        Effect.map(
          readReadState(db, { kind: READ_STATE_TARGET.INBOX_ITEM, id }),
          (mark) => mark.markedUnread,
        ),
      );

      assert.deepEqual(yield* markedUnread, [true, true]);
      yield* withdrawInboxThread(db, withdrawn, withdrawn);
      yield* withdrawInboxThread(db, replied, replied);
      assert.deepEqual(yield* markedUnread, [false, true]);
    }),
  );

  it.effect(
    "the account's items read teammates' items on shared tasks of two workspaces, and none of another workspace",
    () =>
      Effect.gen(function* () {
        const shared = yield* openAgentIn;
        const { agent: second, workspaceId } = yield* openRunAgent;
        const teammate = yield* openUser;
        yield* joinWorkspace(shared.workspaceId, teammate);
        yield* joinWorkspace(workspaceId, teammate);
        const outsider = yield* openAgentIn;
        const onTask = yield* post(shared.agent);
        const ofSecond = yield* post(second);
        const elsewhere = yield* post(outsider.agent);

        const both = [onTask.id, ofSecond.id].toSorted();
        assert.deepEqual(yield* accountItemIdsOf(teammate, 0, 0), { stamps: both, items: both });
        assert.deepEqual(yield* accountItemIdsOf(outsider.agent.userId, 0, 0), {
          stamps: [elsewhere.id],
          items: [elsewhere.id],
        });
      }),
  );

  it.effect(
    "an agent on no task posts a thread on no task, which waits on its starter, its workspace reads, another workspace does not, and the account-wide live read carries it",
    () =>
      Effect.gen(function* () {
        const userId = yield* openUser;
        const workspaceId = yield* openWorkspace(userId);

        const started = yield* createAgent(userId, {
          taskId: null,
          workspaceId,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: null,
          descriptionSnapshot: null,
          prompt: "Keep an eye on the release.",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        assert.ok(Option.isSome(started));
        const agent: InboxAgent = { userId, taskId: null, agentId: started.value.agent.id };
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const posted = yield* post(agent);

        assert.deepEqual(
          Option.getOrThrow(yield* readInboxItemHome(yield* memberDb(teammate), posted.id)),
          {
            agentId: agent.agentId,
            taskId: null,
            workspaceId,
          },
        );
        assert.equal(posted.waitsOn?.userId, userId);
        assert.deepEqual(
          (yield* memberAgentInboxItems(yield* memberDb(teammate), agent.agentId)).map(
            (item) => item.id,
          ),
          [posted.id],
        );
        assert.ok(Option.isNone(yield* readInboxItem(yield* memberDb(outsider), posted.id)));
        assert.ok(Option.isNone(yield* readInboxItemHome(yield* memberDb(outsider), posted.id)));
        assert.deepEqual(
          yield* memberAgentInboxItems(yield* memberDb(outsider), agent.agentId),
          [],
        );
        assert.deepEqual(yield* accountItemIdsOf(teammate, 0, 0), {
          stamps: [posted.id],
          items: [posted.id],
        });

        const waiting = yield* liveAnswerOf(userId, 0);

        assert.deepEqual(
          waiting.items.map(({ id, taskId, waitsOn }) => ({ id, taskId, waitsOn })),
          [{ id: posted.id, taskId: null, waitsOn: userId }],
        );
        assert.equal(
          yield* inboxWaitingCount(yield* memberDb(userId), 0),
          1,
          "a push's badge counts it too",
        );
      }),
  );

  it.effect(
    "a member's Chief of Staff posts a thread its member reads, counts, and answers, which a teammate does none of, and which may wait on no teammate",
    () =>
      Effect.gen(function* () {
        const userId = yield* openUser;
        const teammate = yield* openUser;
        const workspaceId = yield* openWorkspace(userId);
        yield* joinWorkspace(workspaceId, teammate);
        const chief = yield* openChiefOfStaff(userId, workspaceId);
        const agent: InboxAgent = { userId, taskId: null, agentId: chief.id };
        const posted = yield* post(agent);

        const seen = (reader: string) =>
          Effect.gen(function* () {
            return {
              item: Option.isSome(yield* readInboxItem(yield* memberDb(reader), posted.id)),
              agent: (yield* memberAgentInboxItems(yield* memberDb(reader), agent.agentId)).length,
              account: (yield* accountItemIdsOf(reader, 0, 0)).items.length,
            };
          });

        assert.deepEqual(
          [yield* seen(userId), yield* seen(teammate)],
          [
            { item: true, agent: 1, account: 1 },
            { item: false, agent: 0, account: 0 },
          ],
        );
        assert.ok(Option.isNone(yield* answerDone(teammate, posted)));
        assert.deepEqual(
          yield* postInboxThread(agent, {
            ...SETTINGS,
            key: "for-teammate",
            addresseeId: teammate,
          }),
          Result.fail(INBOX_POST_REFUSAL.ADDRESSEE_CANNOT_SEE),
        );
      }),
  );

  it.effect(
    "the live statements of a plan's inbox and an agent's deliver the items their held reads answer, open, answered, and closed alike, to a member and to no one else",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const posted = yield* post(agent);
        const open = yield* post(agent, { ...SETTINGS, key: "open" });
        yield* post(agent, { ...SETTINGS, key: "closed" });
        yield* post(agent, { ...SETTINGS, key: "addressed", addresseeId: teammate });
        assert.ok(
          Option.isSome(
            yield* answerDone(teammate, posted, randomUUID(), [
              attached("first.txt", "text/plain", TRACE),
              attached("second.txt", "text/plain", TRACE),
            ]),
          ),
        );
        assert.ok(Option.isSome(yield* closeInboxItem(agent, "closed", "Not needed after all")));
        yield* TestClock.adjust(Duration.seconds(1));
        assert.ok(
          Option.isSome(
            yield* postInboxMessage(yield* memberDb(teammate), open.id, {
              text: "Here is the trace.",
              clientKey: randomUUID(),
              files: [attached("trace.txt", "text/plain", TRACE)],
            }),
          ),
        );

        for (const reader of [agent.userId, teammate, outsider]) {
          const plan = Option.getOrThrow(
            taskInboxRead.statements({ userId: reader, id: agent.taskId ?? "" }),
          );

          const liveOf = (statements: typeof plan) =>
            Effect.gen(function* () {
              const sql = yield* SqlClient.SqlClient;

              const rows = yield* Effect.all({
                items: sql.unsafe(statements.items.sql, [...statements.items.params]),
                messages: sql.unsafe(statements.messages.sql, [...statements.messages.params]),
                files: sql.unsafe(statements.files.sql, [...statements.files.params]),
              });

              return inboxOfLiveRows(yield* Schema.decodeUnknownEffect(TASK_INBOX_READ.rows)(rows));
            });

          assert.deepEqual(
            yield* liveOf(plan),
            yield* taskInboxItems(yield* memberDb(reader), agent.taskId ?? ""),
          );
        }

        const read = yield* taskInboxItems(yield* memberDb(teammate), agent.taskId ?? "");
        const openOf = (items: typeof read) => items.find((item) => item.id === open.id);
        assert.equal(openOf(read)?.unread, false, "the teammate wrote on it last");
        assert.equal(
          openOf(yield* taskInboxItems(yield* memberDb(agent.userId), agent.taskId ?? ""))?.unread,
          true,
        );
        assert.deepEqual(
          openOf(read)?.thread?.map((message) => [message.text, message.files?.length]),
          [
            [SETTINGS.body, undefined],
            ["Here is the trace.", 1],
          ],
        );
        const answered = read.find((item) => item.id === posted.id);
        assert.deepEqual(answered && answeringOf(answered)?.files?.map((file) => file.name), [
          "first.txt",
          "second.txt",
        ]);
        assert.deepEqual(read.map((item) => item.status).toSorted(), [
          INBOX_STATUS.ANSWERED,
          INBOX_STATUS.CLOSED,
          INBOX_STATUS.OPEN,
          INBOX_STATUS.OPEN,
        ]);
      }),
  );

  it.effect(
    "a thread an agent opens carries the member's chat message that agent was started from, and one a Manager opens the chat message its turn took, to whoever can read that chat and no one else",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { agent, workspaceId } = yield* openAgentIn;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const chief = yield* openChiefOfStaff(agent.userId, workspaceId);
        const manager = chief.id;

        yield* db.insert(inboxMessage).values({
          agentId: manager,
          chatId: "a1a1a1a1",
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          authorName: "Ada",
          text: "Ship the invitations.",
          threadRoot: null,
          clientKey: randomUUID(),
          createdAt: new Date("2026-11-29T20:00:00Z"),
        });

        const originId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager, chatId: "a1a1a1a1" },
          requesterUserId: agent.userId,
        });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.agentId }, [
          { originId, how: ORIGIN_LINK_HOW.NAMED },
        ]);
        const posted = yield* post(agent);

        const fromMessageOf = (reader: string) =>
          Effect.gen(function* () {
            const statements = Option.getOrThrow(
              taskInboxRead.statements({ userId: reader, id: agent.taskId ?? "" }),
            );

            const sql = yield* SqlClient.SqlClient;

            const rowsOf = (statement: LiveStatement) =>
              sql.unsafe(statement.sql, [...statement.params]);

            const live = inboxOfLiveRows(
              yield* Schema.decodeUnknownEffect(TASK_INBOX_READ.rows)(
                yield* Effect.all({
                  items: rowsOf(statements.items),
                  messages: rowsOf(statements.messages),
                  files: rowsOf(statements.files),
                }),
              ),
            ).find((item) => item.id === posted.id);

            const held = (yield* taskInboxItems(yield* memberDb(reader), agent.taskId ?? "")).find(
              (item) => item.id === posted.id,
            );

            return { seen: live !== undefined, live: live?.fromMessage, held: held?.fromMessage };
          });

        const said = {
          agentId: manager,
          chatId: "a1a1a1a1",
          how: FROM_MESSAGE_HOW.INFERRED,
          requesterUserId: agent.userId,
        };

        assert.deepEqual(yield* fromMessageOf(agent.userId), {
          seen: true,
          live: said,
          held: said,
        });
        assert.deepEqual(yield* fromMessageOf(teammate), {
          seen: true,
          live: undefined,
          held: undefined,
        });

        const turnId = yield* openRunningTurn(chief, []);
        yield* takeChatLine(chief, { member: agent.userId, chatId: "c3c3c3c3", turnId });

        const asked = yield* post(
          { userId: agent.userId, taskId: null, agentId: manager },
          { ...SETTINGS, key: "release-notes" },
        );

        const managerItems = yield* memberAgentInboxItems(yield* memberDb(agent.userId), manager);
        assert.deepEqual(managerItems.find((item) => item.id === asked.id)?.fromMessage, {
          agentId: manager,
          chatId: "c3c3c3c3",
          how: FROM_MESSAGE_HOW.ONLY,
          requesterUserId: agent.userId,
        });
      }),
  );

  it.effect(
    "a page of items finds the chat message each came from without reading the other Managers or their chats, and names it to no teammate who cannot open that chat",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const { agent, workspaceId } = yield* openAgentIn;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const chief = yield* openChiefOfStaff(agent.userId, workspaceId);
        const turnId = yield* openRunningTurn(chief, []);
        yield* takeChatLine(chief, { member: agent.userId, chatId: "a1a1a1a1", turnId });

        const originId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: chief.id, chatId: "a1a1a1a1" },
          requesterUserId: agent.userId,
        });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.agentId }, [
          { originId, how: ORIGIN_LINK_HOW.NAMED },
        ]);
        const posted = yield* post(agent);

        yield* sql.unsafe(
          `with opened as (
             insert into conversations (user_id, kind, runtime)
             select $1, conversations.kind, conversations.runtime
             from conversations join agent on agent.conversation_id = conversations.id, generate_series(1, 2000)
             where agent.id = $2::uuid returning conversations.id
           ), managers as (
             insert into agent (user_id, organization_id, kind, model, effort, conversation_id, idempotency_key)
             select $1, source.organization_id, source.kind, source.model, source.effort, opened.id, gen_random_uuid()
             from opened join agent as source on source.id = $2::uuid returning id
           )
           insert into inbox_message (agent_id, chat_id, author, author_name, text, client_key, created_at)
           select managers.id, 'a1a1a1a1', $3, 'Ada', 'Ship the invitations.', gen_random_uuid(), now() from managers`,
          [agent.userId, chief.id, INBOX_MESSAGE_AUTHOR.MEMBER],
        );
        yield* sql.unsafe("analyze agent, inbox_message");

        const pageFor = (userId: string) => {
          const page = inboxItemsRead.delta?.page?.statements(
            {
              userId,
              since: "0",
              threads: "",
              settledFrom: "",
              settledSince: "0",
              threadsPaged: "",
            },
            { keys: [posted.id], first: false },
          );

          assert.ok(page !== undefined);

          return Option.getOrThrow(page).items;
        };

        const fromMessagesOf = (userId: string) =>
          Effect.map(runLive(pageFor(userId), INBOX_ITEMS_READ.parts.items.row), (rows) =>
            rows.map((row) => [row.id, row.fromMessage?.chatId]),
          );

        assert.deepEqual(yield* fromMessagesOf(agent.userId), [[posted.id, "a1a1a1a1"]]);
        assert.deepEqual(yield* fromMessagesOf(teammate), [[posted.id, undefined]]);

        const read = yield* Effect.all({
          reached: mostRowsReadOf(pageFor(agent.userId)),
          unreached: mostRowsReadOf(pageFor(teammate)),
        });

        assert.deepEqual(
          EffectRecord.filter(read, (most) => most >= 100),
          {},
          "no step of a page of one reads the other Managers or their chats",
        );
      }),
  );

  it.effect(
    "the live statements of the account's read deliver the rows its held read answers, under the keys the wire reads them by, to every member it answers and to no one else",
    () =>
      Effect.gen(function* () {
        const onTask = yield* openAgentIn;
        const { agent: ofRun, workspaceId } = yield* openRunAgentOf(true);
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        yield* joinWorkspace(onTask.workspaceId, teammate);
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);
        const first = yield* post(onTask.agent);
        const second = yield* post(onTask.agent, { ...SETTINGS, key: "second" });
        yield* post(ofRun);
        yield* Database.use((db) =>
          db
            .update(inboxItem)
            .set({ updatedAt: new Date(TIED_AT) })
            .where(inArray(inboxItem.id, [first.id, second.id])),
        );
        assert.ok(yield* markInboxItemRead(yield* memberDb(onTask.agent.userId), first.id));
        const shelved = yield* startTask(onTask.agent.userId, { name: "Billing export" });

        const shelvedAgent = yield* createAgent(onTask.agent.userId, {
          taskId: shelved.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Billing export\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        assert.ok(Option.isSome(shelvedAgent));
        yield* updateTask(onTask.agent.userId, shelved.id, { status: TASK_STATUS.DONE });
        yield* post({
          userId: onTask.agent.userId,
          taskId: shelved.id,
          agentId: shelvedAgent.value.agent.id,
        });

        const owner = onTask.agent.userId;

        for (const reader of [owner, ofRun.userId, teammate, outsider]) {
          const held = yield* accountInboxPast(yield* memberDb(reader), INBOX_CURSOR_START);
          const live = yield* liveAnswerOf(reader, held.readAt);
          assert.deepEqual({ ...live, cursor: held.cursor }, held);
        }

        const shelvedRead = yield* liveAnswerOf(onTask.agent.userId, 0);
        assert.ok(
          shelvedRead.tasks.some((task) => task.taskId === shelved.id),
          "the settled task is listed",
        );
        assert.ok(
          shelvedRead.items.some((item) => item.taskId === shelved.id),
          "its item waits like any other",
        );
        const read = yield* accountInboxPast(yield* memberDb(teammate), INBOX_CURSOR_START);
        assert.equal(read.items.length + (read.taskless?.length ?? 0), 4);

        const unreadOf = (answer: typeof read) =>
          answer.items.find((item) => item.id === first.id)?.unread;

        assert.equal(unreadOf(read), true, "the teammate has not read it");
        assert.equal(
          unreadOf(yield* accountInboxPast(yield* memberDb(owner), INBOX_CURSOR_START)),
          false,
        );
      }),
  );

  it.effect(
    "count what waits on the reader alike in SQL and as the reader counts it, leaving out an ask the reader set aside, only for that reader, and not a thread whose plain message they kept",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const reader = agent.userId;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const hour = Duration.toMillis(Duration.hours(1));
        yield* post(agent, { title: "Deploy finished", body: "Staging is up.", key: "waits" });
        const waits = yield* post(agent, { ...SETTINGS, key: "waits" });

        const notice = yield* post(agent, {
          title: "Preview ready",
          body: "Nothing to decide.",
          key: "notice",
        });

        const theirs = yield* post(agent, { ...SETTINGS, key: "teammate", addresseeId: teammate });
        const later = yield* post(agent, { ...SETTINGS, key: "later" });
        const due = yield* post(agent, { ...SETTINGS, key: "due" });
        const aside = yield* post(agent, { ...SETTINGS, key: "aside" });
        yield* post(agent, { ...SETTINGS, key: "closed" });
        yield* closeInboxItem(agent, "closed", "Did it myself.");
        yield* TestClock.adjust(Duration.hours(2));
        const now = yield* Clock.currentTimeMillis;
        assert.ok(yield* remindInboxItem(yield* memberDb(reader), later.id, new Date(now + hour)));
        assert.ok(yield* remindInboxItem(yield* memberDb(reader), due.id, new Date(now - hour)));

        const setAside = (itemId: string) =>
          Effect.gen(function* () {
            const read = Option.getOrThrow(yield* readInboxItem(yield* memberDb(reader), itemId));
            const subject = { kind: LATER_SUBJECT.MESSAGE, messageId: openAskOf(read.item) };
            yield* putLaterItem(yield* memberDb(reader), subject, null);
          });

        yield* setAside(aside.id);
        yield* setAside(theirs.id);

        const waitsThread = Option.getOrThrow(
          yield* readInboxItem(yield* memberDb(reader), waits.id),
        ).item;

        const plain = waitsThread.thread?.find((each) => each.ask === undefined)?.id ?? "";
        yield* putLaterItem(
          yield* memberDb(reader),
          { kind: LATER_SUBJECT.MESSAGE, messageId: plain },
          null,
        );

        const setAsideFor = (userId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(userId), (db) => readInboxItem(db, aside.id)),
            (read) => Option.getOrThrow(read).item.setAside,
          );

        const counted = inboxRowsOf(
          yield* taskInboxItems(yield* memberDb(reader), agent.taskId),
        ).filter((item) => waitsOnReaderNow(item, reader, now)).length;

        assert.equal(yield* setAsideFor(reader), true, "the reader's own set-aside");
        assert.equal(yield* setAsideFor(teammate), undefined, "never another's");
        assert.equal(
          yield* inboxWaitingCount(yield* memberDb(reader), now),
          2,
          "the service's count",
        );
        assert.equal(counted, 2, "the reader's count");
        assert.equal(
          yield* inboxWaitingCount(yield* memberDb(teammate), now),
          1,
          "the teammate's own ask",
        );

        const readerTasks = yield* accountInboxTasks(yield* memberDb(reader));
        const taskSummary = readerTasks.find((each) => each.taskId === agent.taskId);
        assert.equal(
          taskSummary?.toDo,
          4,
          "toDo counts open asks waiting on the reader, not notices",
        );

        const listedFor = (userId: string, itemId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(userId), (db) => accountWaitingItems(db)),
            (items) => items.some((each) => each.id === itemId),
          );

        assert.equal(yield* listedFor(reader, aside.id), false, "off the reader's waiting list");
        assert.equal(yield* listedFor(teammate, aside.id), true, "still on the teammate's");
        assert.equal(yield* listedFor(reader, notice.id), false, "notice off the waiting list");
        assert.equal(
          (yield* accountWaitingStamps(yield* memberDb(reader))).some(
            (each) => each.id === notice.id,
          ),
          false,
          "notice off the waiting stamps",
        );

        const secondWorkspaceId = yield* openWorkspace(reader);
        assert.notEqual(secondWorkspaceId, workspaceId, "a distinct second workspace");

        const secondTask = yield* createTask(reader, {
          name: "Other workspace task",
          repository: "acme/other",
          githubAccess: GITHUB_ACCESS.APP,
          organizationId: secondWorkspaceId,
        });

        const secondStarted = yield* createAgent(reader, {
          taskId: secondTask.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/other",
          githubAccess: GITHUB_ACCESS.APP,
          descriptionSnapshot: "# Other workspace task\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const secondAgent = {
          userId: reader,
          taskId: secondTask.id,
          agentId: Option.getOrThrow(secondStarted).agent.id,
        };

        yield* post(secondAgent, {
          title: "Other workspace notice",
          body: "FYI only.",
          key: "other-notice",
        });
        assert.equal(
          yield* inboxWaitingCount(yield* memberDb(reader), now),
          2,
          "a notice in another workspace never inflates the account waiting count",
        );
        yield* post(secondAgent, { ...SETTINGS, key: "other-ask" });
        assert.equal(
          yield* inboxWaitingCount(yield* memberDb(reader), now),
          3,
          "an open ask in another workspace still counts across workspaces",
        );
      }),
  );

  it.effect(
    "the account's live Inbox answers each reader their own unread, marked unread, read through, earliest reminder, and set-aside, and an outsider nothing",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const outsider = yield* openUser;
        const own = yield* memberDb(agent.userId);
        const theirs = yield* memberDb(teammate);
        const notice = { title: "Deploy finished", body: "Staging is up." };
        const untouched = yield* post(agent, { ...SETTINGS, key: "untouched" });
        const read = yield* post(agent, { ...SETTINGS, key: "read" });
        const marked = yield* post(agent, { ...SETTINGS, key: "marked" });
        yield* post(agent, { ...notice, key: "reminded" });
        const reminded = yield* post(agent, { ...SETTINGS, key: "reminded" });
        const aside = yield* post(agent, { ...SETTINGS, key: "aside" });
        const now = yield* Clock.currentTimeMillis;
        const [soon, later] = [now + 60 * 60_000, now + 2 * 60 * 60_000];

        const thread = Option.getOrThrow(yield* readInboxItem(own, reminded.id)).item;
        const ask = openAskOf(thread);
        const plain = thread.thread?.find((message) => message.id !== ask)?.id ?? "";

        const keep = (db: typeof own, messageId: string, at: number | null) =>
          putLaterItem(
            db,
            { kind: LATER_SUBJECT.MESSAGE, messageId },
            at === null ? null : new Date(at),
          );

        yield* markInboxItemRead(own, read.id);
        yield* markInboxItemRead(own, marked.id);
        yield* markInboxItemUnread(own, marked.id);
        yield* keep(own, ask, later);
        yield* keep(own, plain, soon);
        yield* keep(own, openAskOf(aside), null);
        yield* markInboxItemRead(theirs, untouched.id);
        yield* keep(theirs, ask, later);

        const marksFor = (userId: string) =>
          Effect.gen(function* () {
            const parts = Option.getOrThrow(
              inboxItemsRead.statements({
                userId,
                since: "0",
                threads: "",
                settledFrom: "",
                settledSince: "0",
                threadsPaged: "",
              }),
            );

            const items = yield* runLive(parts.items, INBOX_ITEMS_READ.parts.items.row);
            const stamps = yield* runLive(parts.stamps, INBOX_ITEMS_READ.parts.stamps.row);

            const standing = (row: (typeof items)[number] | (typeof stamps)[number]) => [
              row.id,
              row.unread,
              row.remindAt,
              row.snoozedUntil,
              row.remindMessageId,
              row.setAside,
            ];

            assert.deepEqual(stamps.map(standing).toSorted(), items.map(standing).toSorted());

            return EffectRecord.fromEntries(
              items.map((row) => [
                row.id,
                [
                  row.unread,
                  row.markedUnread,
                  row.readThrough,
                  row.remindAt,
                  row.remindMessageId,
                  row.setAside,
                ],
              ]),
            );
          });

        const unread = [true, false, null, null, null, false];

        assert.deepEqual(yield* marksFor(agent.userId), {
          [untouched.id]: unread,
          [read.id]: [false, false, read.updatedAt, null, null, false],
          [marked.id]: [true, true, marked.updatedAt, null, null, false],
          [reminded.id]: [true, false, null, soon, plain, false],
          [aside.id]: [true, false, null, null, null, true],
        });
        assert.deepEqual(yield* marksFor(teammate), {
          [untouched.id]: [false, false, untouched.updatedAt, null, null, false],
          [read.id]: unread,
          [marked.id]: unread,
          [reminded.id]: [true, false, null, later, ask, false],
          [aside.id]: unread,
        });
        assert.deepEqual(yield* marksFor(outsider), {});
      }),
  );

  it.effect(
    "a reminder set the old way lands on the message it names, else the open ask, else the first message, reads back as the thread's earliest, and ending one completes it rather than setting its thread aside",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const reader = agent.userId;
        const notice = { title: "Deploy finished", body: "The deploy to staging finished." };
        yield* post(agent, { ...notice, key: "asked" });
        const asked = yield* post(agent, { ...SETTINGS, key: "asked" });
        const plain = yield* post(agent, { ...notice, key: "plain" });
        const now = yield* Clock.currentTimeMillis;
        const [soon, later] = [now + 60 * 60_000, now + 2 * 60 * 60_000];

        const threadOf = (itemId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(reader), (db) => readInboxItem(db, itemId)),
            (read) => Option.getOrThrow(read).item,
          );

        const askedItem = yield* threadOf(asked.id);
        const ask = openAskOf(askedItem);
        const first = askedItem.thread?.find((message) => message.id !== ask)?.id ?? "";
        const plainFirst = (yield* threadOf(plain.id)).thread?.[0]?.id ?? "";

        const remindedOn = (itemId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(reader), (db) => readInboxItem(db, itemId)),
            (read) => {
              const { item } = Option.getOrThrow(read);

              return [item.remindAt, item.remindMessageId, item.setAside];
            },
          );

        const landed = Effect.map(listLaterItems(reader), (items) =>
          items
            .map((each) => [
              each.messageId,
              each.remindAt?.getTime() ?? null,
              each.completedAt !== null,
            ])
            .toSorted(),
        );

        const listening = yield* (yield* SyncListener).listen;
        yield* remindInboxItem(yield* memberDb(reader), asked.id, new Date(later));
        const remindedHeard = yield* changesSent(listening);
        const onAsk = yield* remindedOn(asked.id);
        yield* remindInboxItem(yield* memberDb(reader), asked.id, new Date(soon), first);
        const onNamed = yield* remindedOn(asked.id);
        yield* remindInboxItem(yield* memberDb(reader), plain.id, new Date(later));
        const standing = yield* landed;
        yield* remindInboxItem(yield* memberDb(reader), asked.id, null);
        yield* remindInboxItem(yield* memberDb(reader), plain.id, null, null, new Date(later));

        assert.ok(
          wakes(remindedHeard, taskInboxRead.topics({ userId: reader, id: agent.taskId ?? "" })),
          "the task's open Inbox hears it",
        );
        assert.deepEqual(onAsk, [later, ask, undefined], "the open ask");
        assert.deepEqual(
          onNamed,
          [soon, first, undefined],
          "the message named, in the ask's place",
        );
        assert.deepEqual(
          standing,
          [
            [first, soon, false],
            [ask, null, true],
            [plainFirst, later, false],
          ].toSorted(),
        );
        assert.deepEqual(yield* remindedOn(asked.id), [undefined, undefined, undefined]);
        assert.deepEqual(yield* remindedOn(plain.id), [undefined, undefined, undefined]);
        assert.deepEqual(
          yield* landed,
          [
            [first, null, true],
            [ask, null, true],
            [plainFirst, null, true],
          ].toSorted(),
        );

        yield* putLaterItem(
          yield* memberDb(reader),
          { kind: LATER_SUBJECT.MESSAGE, messageId: ask },
          null,
        );
        const setAside = yield* remindedOn(asked.id);
        yield* remindInboxItem(yield* memberDb(reader), asked.id, new Date(later), first);

        assert.deepEqual(setAside, [undefined, undefined, true]);
        assert.deepEqual(
          yield* remindedOn(asked.id),
          [later, first, undefined],
          "a reminder set the old way lifts the set-aside",
        );
      }),
  );

  it.effect(
    "answering an ask, or its task settling, finishes every reader's Later item on the ask's message, timed or set aside, and leaves one on a plain message of the thread",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const reader = agent.userId;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const notice = { title: "Deploy finished", body: "The deploy to staging finished." };
        yield* post(agent, { ...notice, key: "asked" });
        const posted = yield* post(agent, { ...SETTINGS, key: "asked" });

        const item = Option.getOrThrow(
          yield* readInboxItem(yield* memberDb(reader), posted.id),
        ).item;

        const ask = openAskOf(item);
        const plain = item.thread?.find((message) => message.id !== ask)?.id ?? "";
        const now = yield* Clock.currentTimeMillis;
        const inAnHour = new Date(now + Duration.toMillis(Duration.hours(1)));
        yield* putLaterItem(
          yield* memberDb(reader),
          { kind: LATER_SUBJECT.MESSAGE, messageId: ask },
          inAnHour,
        );
        yield* putLaterItem(
          yield* memberDb(teammate),
          { kind: LATER_SUBJECT.MESSAGE, messageId: ask },
          null,
        );
        yield* putLaterItem(
          yield* memberDb(reader),
          { kind: LATER_SUBJECT.MESSAGE, messageId: plain },
          null,
        );

        assert.ok(Option.isSome(yield* answerDone(teammate, item)));

        const standing = (userId: string) =>
          Effect.map(listLaterItems(userId), (items) =>
            items
              .map((each) => [each.messageId, each.remindAt, each.completedAt !== null])
              .toSorted(),
          );

        assert.deepEqual(
          yield* standing(reader),
          [
            [ask, null, true],
            [plain, null, false],
          ].toSorted(),
        );
        assert.deepEqual(yield* standing(teammate), [[ask, null, true]]);

        const settled = yield* post(agent, { ...SETTINGS, key: "settled" });

        const settledAsk = openAskOf(
          Option.getOrThrow(yield* readInboxItem(yield* memberDb(reader), settled.id)).item,
        );

        yield* putLaterItem(
          yield* memberDb(reader),
          { kind: LATER_SUBJECT.MESSAGE, messageId: settledAsk },
          inAnHour,
        );
        yield* updateTask(reader, agent.taskId ?? "", { status: TASK_STATUS.DONE });

        const row = (yield* listLaterItems(reader)).find((each) => each.messageId === settledAsk);

        assert.ok(row !== undefined, "the Later row stays");
        assert.notEqual(row.completedAt, null, "the task's settle withdrew it");
      }),
  );

  it.effect(
    "an answer's files are kept on the message that carries it in the order attached, named by name and type, and served as their bytes to every member and nobody else; an answer not taken keeps none",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const posted = yield* post(agent);
        const { id } = posted;

        const files = [
          attached("trace.txt", AGENT_ATTACHMENT_TYPE.TEXT, TRACE),
          attached("after.png", AGENT_ATTACHMENT_TYPE.PNG, SHOT),
        ];

        const elsewhere = { ...posted, thread: [] };
        assert.ok(Option.isNone(yield* answerDone(teammate, elsewhere, randomUUID(), files)));
        assert.equal(
          answeringOf(Option.getOrThrow(yield* readInboxItem(yield* memberDb(teammate), id)).item),
          undefined,
        );

        const answered = Option.getOrThrow(
          yield* answerDone(teammate, posted, randomUUID(), files),
        );

        const kept = answeringOf(answered)?.files;
        assert.deepEqual(
          kept?.map((file) => [file.name, file.mediaType]),
          [
            ["trace.txt", AGENT_ATTACHMENT_TYPE.TEXT],
            ["after.png", AGENT_ATTACHMENT_TYPE.PNG],
          ],
        );
        const [trace, shot] = kept ?? [];
        assert.ok(trace && shot);

        for (const reader of [agent.userId, teammate]) {
          const read = Option.getOrThrow(yield* readInboxItem(yield* memberDb(reader), id)).item;
          assert.deepEqual(answeringOf(read)?.files, kept);

          const found: Option.Option<{
            readonly contentType: string;
            readonly body: AttachmentBody;
          }> = yield* readInboxAttachment(yield* memberDb(reader), id, trace.attachmentId);

          const served: { readonly contentType: string; readonly body: AttachmentBody } =
            Option.getOrThrow(found);

          assert.equal(served.contentType, AGENT_ATTACHMENT_TYPE.TEXT);
          assert.deepEqual(new Uint8Array(blobs.bytesOf(served.body)), TRACE);
        }

        assert.ok(
          Option.isNone(
            yield* readInboxAttachment(yield* memberDb(outsider), id, shot.attachmentId),
          ),
        );
      }),
  );

  it.effect(
    "an answer is taken only while the item is open, withdrawn only under its own key, and another account's finds nothing",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const other = yield* openUser;
        const posted = yield* post(agent);
        const { id } = posted;
        assert.ok(Option.isNone(yield* answerDone(other, posted)));
        const key = randomUUID();
        assert.ok(Option.isSome(yield* answerDone(agent.userId, posted, key)));
        assert.ok(
          Option.isNone(
            yield* withdrawInboxAnswer(yield* memberDb(agent.userId), id, randomUUID()),
          ),
        );

        const reopened = Option.getOrThrow(
          yield* withdrawInboxAnswer(yield* memberDb(agent.userId), id, key),
        );

        assert.equal(reopened.status, INBOX_STATUS.OPEN);
        yield* closeInboxItem(agent, SETTINGS.key, "Did it myself.");
        assert.ok(
          Option.isNone(yield* answerDone(agent.userId, reopened)),
          "a closed item takes no answer",
        );
        assert.deepEqual(yield* taskInboxItems(yield* memberDb(other), agent.taskId), []);
      }),
  );

  it.effect(
    "a member reads and answers the items of an agent a teammate started, and a non-member reads and answers none",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const posted = yield* post(agent);
        const { id } = posted;

        assert.deepEqual(
          (yield* taskInboxItems(yield* memberDb(teammate), agent.taskId)).map((each) => each.id),
          [id],
        );
        assert.ok(Option.isSome(yield* readInboxItem(yield* memberDb(teammate), id)));
        const key = randomUUID();
        assert.equal(
          Option.getOrUndefined(yield* answerDone(teammate, posted, key))?.status,
          INBOX_STATUS.ANSWERED,
        );
        assert.equal(
          Option.getOrUndefined(yield* withdrawInboxAnswer(yield* memberDb(teammate), id, key))
            ?.status,
          INBOX_STATUS.OPEN,
        );

        const posted2 = yield* post(agent, { ...SETTINGS, key: "still-open" });
        assert.deepEqual(
          (yield* accountWaitingItems(yield* memberDb(teammate))).map((each) => each.id).sort(),
          [id, posted2.id].sort(),
        );
        assert.deepEqual(
          (yield* accountWaitingItems(yield* memberDb(teammate))).map((each) => each.startedBy),
          [agent.userId, agent.userId],
          "the teammate's read names who started the agent, whom it asks",
        );
        assert.deepEqual(
          (yield* accountInboxTasks(yield* memberDb(teammate))).map((each) => each.taskId),
          [agent.taskId],
        );
        assert.deepEqual(yield* accountWaitingItems(yield* memberDb(stranger)), []);
        assert.deepEqual(yield* accountInboxTasks(yield* memberDb(stranger)), []);

        assert.deepEqual(yield* taskInboxItems(yield* memberDb(stranger), agent.taskId), []);
        assert.ok(Option.isNone(yield* readInboxItem(yield* memberDb(stranger), id)));
        assert.ok(Option.isNone(yield* answerDone(stranger, posted)));
      }),
  );

  it.effect(
    "an agent whose starter no longer sees its task still posts, and reads its own asks, addressed to no one who cannot see them, while that starter, whom an ask on a task assigned to nobody waits on, reads, counts, and answers none of them, in the Inbox, or the task's or the agent's read",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;

        const task = yield* startTask(owner, {
          name: "Teammate invitations",
          repository: "acme/relay",
          githubAccess: GITHUB_ACCESS.APP,
        });

        yield* joinWorkspace(task.workspaceId, teammate);

        const started = yield* createAgent(teammate, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          githubAccess: GITHUB_ACCESS.APP,
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        yield* Database.use((db) =>
          db
            .update(taskTable)
            .set({ githubAccess: GITHUB_ACCESS.TOKEN })
            .where(eq(taskTable.id, task.id)),
        );
        yield* updateTask(owner, task.id, { assigneeId: null });

        const agent = {
          userId: teammate,
          taskId: task.id,
          agentId: Option.getOrThrow(started).agent.id,
        };

        assert.deepEqual(
          yield* postInboxThread(agent, {
            ...SETTINGS,
            key: "for-teammate",
            addresseeId: teammate,
          }),
          Result.fail(INBOX_POST_REFUSAL.ADDRESSEE_CANNOT_SEE),
          "an ask is addressed to no one who cannot see its thread",
        );
        const posted = yield* post(agent);
        assert.deepEqual(
          (yield* agentInboxItems(agent)).map((each) => each.id),
          [posted.id],
          "the agent reads its own ask, as it acts as itself",
        );

        const seen = (userId: string) =>
          Effect.gen(function* () {
            const account = yield* accountInboxPast(yield* memberDb(userId), INBOX_CURSOR_START);

            return {
              item: Option.isSome(yield* readInboxItem(yield* memberDb(userId), posted.id)),
              task: (yield* taskInboxItems(yield* memberDb(userId), task.id)).length,
              agent: (yield* memberAgentInboxItems(yield* memberDb(userId), agent.agentId)).length,
              account: account.items.length + account.tasks.length,
              stamps: (yield* accountWaitingStamps(yield* memberDb(userId))).length,
            };
          });

        assert.deepEqual(yield* seen(owner), {
          item: true,
          task: 1,
          agent: 1,
          account: 2,
          stamps: 1,
        });
        assert.deepEqual(yield* seen(teammate), {
          item: false,
          task: 0,
          agent: 0,
          account: 0,
          stamps: 0,
        });
        assert.ok(Option.isNone(yield* answerDone(teammate, posted)));
      }),
  );

  it.effect(
    "a member's acknowledge and reply, with and without the revision that acknowledges, are drawn as the store then writes them",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const reader = { userId: agent.userId, name: "Test User" };
        const notice = { title: "Deploy finished", body: "The deploy to staging finished." };

        const drawnAndWritten = <E, R>(
          key: string,
          draw: (item: InboxItem, now: number) => InboxItem,
          write: (item: InboxItem) => Effect.Effect<Option.Option<InboxItem>, E, R>,
        ) =>
          Effect.gen(function* () {
            yield* post(agent, { ...notice, key });
            yield* TestClock.adjust(Duration.seconds(1));
            const posted = yield* agentInboxItemOfKey(agent, key);

            const read = yield* readInboxItem(
              yield* memberDb(agent.userId),
              Option.getOrThrow(posted).id,
            );

            const { item } = Option.getOrThrow(read);
            yield* TestClock.adjust(Duration.seconds(1));
            const now = yield* Clock.currentTimeMillis;
            const written = Option.getOrThrow(yield* write(item));

            const placed = ({ status, answeredBy, settledAt, updatedAt, unread }: InboxItem) => ({
              status,
              answeredBy,
              settledAt,
              updatedAt,
              unread,
            });

            return { drawn: placed(draw(item, now)), written: placed(written) };
          });

        const replied = (key: string, revision: boolean) =>
          drawnAndWritten(
            key,
            (item, at) => {
              const sending: InboxSending = {
                kind: INBOX_SENDING.REPLY,
                key: "reply",
                text: "Thanks.",
                ...(revision ? { revision: item.revision } : undefined),
                at,
              };

              return inboxSendingDrawn(item, [sending], reader);
            },
            (item) =>
              Effect.map(
                Effect.flatMap(memberDb(agent.userId), (db) =>
                  postInboxMessage(db, item.id, {
                    text: "Thanks.",
                    clientKey: randomUUID(),
                    ...(revision ? { revision: item.revision } : undefined),
                  }),
                ),
                Option.map((messaged) => messaged.item),
              ),
          );

        const acknowledged = yield* drawnAndWritten(
          "acknowledged",
          (item, now) => acknowledgedNow(item, reader, now),
          (item) =>
            Effect.flatMap(memberDb(agent.userId), (db) =>
              acknowledgeInboxItem(db, item.id, item.revision, randomUUID()),
            ),
        );

        const repliedPlain = yield* replied("replied", false);
        const repliedAcknowledging = yield* replied("replied-at-revision", true);

        assert.deepEqual(acknowledged.drawn, acknowledged.written);
        assert.deepEqual(repliedPlain.drawn, repliedPlain.written);
        assert.deepEqual(repliedAcknowledging.drawn, repliedAcknowledging.written);
        assert.equal(repliedAcknowledging.written.status, INBOX_STATUS.ANSWERED);
      }),
  );
});

it.layer(Layer.merge(getTestDB(), blobs.layer))("a thread's addressee", (it) => {
  it.effect(
    "a follow-up on an open ask readdresses it where it names a member, and a post addressed outside its workspace is refused",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const elsewhere = yield* openAgentIn;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const asked = yield* post(agent, SETTINGS);
        const followUp = { key: SETTINGS.key, body: "The setting is under Branches." };

        const readdressed = yield* post(agent, { ...followUp, addresseeId: teammate });

        const refused = yield* postInboxThread(agent, {
          ...SETTINGS,
          addresseeId: elsewhere.agent.userId,
        });

        assert.equal(readdressed.id, asked.id);
        assert.equal(readdressed.waitsOn?.userId, teammate);
        assert.deepEqual(refused, Result.fail(INBOX_POST_REFUSAL.NO_ADDRESSEE));
      }),
  );

  it.effect(
    "an ask on one message of a chat thread replaces the ask open on another message of it, and leaves another account's chat under the same ids open",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const outsider = yield* openAgent;
        const [root, reply] = ["1a2b3c4d", "5e6f7a8b"];
        yield* openChatThread(agent.agentId, root, reply);
        yield* openChatThread(outsider.agentId, root, reply);
        yield* post(outsider, { ...SETTINGS, key: root });
        yield* post(agent, { ...SETTINGS, key: root });

        const posted = yield* postInboxThread(agent, { ...SETTINGS, key: reply });

        assert.ok(Result.isSuccess(posted));
        assert.deepEqual(yield* askStatusesOf(agent, root), {
          status: INBOX_STATUS.CLOSED,
          asks: [INBOX_ASK_STATUS.REPLACED],
        });

        assert.deepEqual(yield* askStatusesOf(agent, reply), {
          status: INBOX_STATUS.OPEN,
          asks: [INBOX_ASK_STATUS.OPEN],
        });

        assert.deepEqual(yield* askStatusesOf(outsider, root), {
          status: INBOX_STATUS.OPEN,
          asks: [INBOX_ASK_STATUS.OPEN],
        });
      }),
  );

  it.effect(
    "an ask its agent withdraws or replaces reads as read for every member, and a reply written after it reads as new again",
    () =>
      Effect.gen(function* () {
        const { agent, workspaceId } = yield* openAgentIn;
        const teammate = yield* openUser;
        yield* joinWorkspace(workspaceId, teammate);
        const [root, reply] = ["9c8d7e6f", "0a1b2c3d"];
        yield* openChatThread(agent.agentId, root, reply);
        const withdrawn = yield* post(agent, { ...SETTINGS, key: "withdrawn" });
        const replaced = yield* post(agent, { ...SETTINGS, key: root });
        yield* TestClock.adjust(Duration.seconds(1));
        assert.ok(Option.isSome(yield* closeInboxItem(agent, "withdrawn", "Overtaken on main.")));
        assert.ok(Result.isSuccess(yield* postInboxThread(agent, { ...SETTINGS, key: reply })));

        const unreadOf = (reader: string, itemId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(reader), (db) => taskInboxItems(db, agent.taskId)),
            (items) => items.find((item) => item.id === itemId)?.unread,
          );

        for (const reader of [agent.userId, teammate]) {
          assert.equal(yield* unreadOf(reader, withdrawn.id), false);
          assert.equal(yield* unreadOf(reader, replaced.id), false);
        }

        yield* TestClock.adjust(Duration.seconds(1));
        assert.ok(
          Option.isSome(
            yield* postInboxMessage(yield* memberDb(teammate), withdrawn.id, {
              text: "It came back on the release branch.",
              clientKey: randomUUID(),
            }),
          ),
        );

        assert.equal(yield* unreadOf(agent.userId, withdrawn.id), true);
      }),
  );

  it.effect(
    "a chat ask is kept on the chat message that asks it, with no second row, and answering that message settles its thread",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const [root, reply] = ["2b3c4d5e", "6f7a8b9c"];
        yield* openChatThread(agent.agentId, root, reply);

        const asked = yield* post(agent, { ...SETTINGS, key: reply, onChatRow: true });
        const db = yield* Database;

        const rows = yield* db
          .select({ id: inboxMessage.id, chatId: inboxMessage.chatId, text: inboxMessage.text })
          .from(inboxMessage)
          .where(eq(inboxMessage.itemId, asked.id));

        assert.deepEqual(
          rows.map(({ chatId, text }) => ({ chatId, text })),
          [{ chatId: reply, text: "Which name should the invite email use?" }],
        );
        assert.equal(openAskOf(asked), rows[0]?.id);

        const answered = yield* answerDone(agent.userId, asked);
        assert.equal(Option.getOrThrow(answered).status, INBOX_STATUS.ANSWERED);
      }),
  );

  it.effect(
    "a chat ask's body picture stands inline in its item thread, between the words it was written between, while its chat message keeps the chat's words",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const [root, reply] = ["8b9c0d1e", "2f3a4b5c"];
        yield* openChatThread(agent.agentId, root, reply);

        const body = "The release notes are drafted.\n\n![Notes](/workspace/notes.png)\n\nShip it?";
        const asking = { ...SETTINGS, key: reply, body, onChatRow: true };

        const picture = {
          path: "/workspace/notes.png",
          name: "notes.png",
          contentType: AGENT_ATTACHMENT_TYPE.PNG,
          bytes: SHOT,
        };

        const asked = Result.getOrThrow(yield* postInboxThread(agent, asking, [picture]));

        const read = Option.getOrThrow(
          yield* readInboxItem(yield* memberDb(agent.userId), asked.id),
        ).item;

        const [message] = read.thread ?? [];
        const inline = /^The release notes are drafted\.\n\n!\[Notes\]\((\S+)\)\n\nShip it\?$/u;
        const address = inline.exec(message?.text ?? "")?.[1] ?? "";

        const named = inboxAttachmentOf(address);
        const [kept] = message?.files ?? [];
        assert.ok(kept, message?.text);
        assert.deepEqual([named?.itemId, named?.attachmentId], [asked.id, kept.attachmentId]);

        const db = yield* Database;

        const chat = yield* db
          .select({ text: inboxMessage.text })
          .from(inboxMessage)
          .where(eq(inboxMessage.chatId, reply));

        assert.deepEqual(chat, [{ text: "Which name should the invite email use?" }]);
      }),
  );

  it.effect(
    "a chat ask whose chat message is gone by the time it is posted still stands, on a row of its own",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const asked = yield* post(agent, { ...SETTINGS, key: "4d5e6f7a", onChatRow: true });
        const db = yield* Database;

        const rows = yield* db
          .select({ id: inboxMessage.id, chatId: inboxMessage.chatId })
          .from(inboxMessage)
          .where(eq(inboxMessage.itemId, asked.id));

        assert.deepEqual(
          rows.map(({ chatId }) => chatId),
          [null],
        );
        assert.equal(openAskOf(asked), rows[0]?.id);
      }),
  );

  it.effect(
    "an answer that names a chat ask by the id of the second row it was once kept on still answers it",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const [root, reply] = ["3c4d5e6f", "7a8b9c0d"];
        yield* openChatThread(agent.agentId, root, reply);

        const asked = yield* post(agent, { ...SETTINGS, key: reply, onChatRow: true });
        const twinId = randomUUID();
        const db = yield* Database;
        yield* db.insert(inboxMessageAlias).values({ twinId, messageId: openAskOf(asked) });

        const answered = yield* answerInboxAsk(yield* memberDb(agent.userId), asked.id, {
          answers: { ask: twinId, reply: INBOX_REPLY.DONE },
          text: "",
          clientKey: randomUUID(),
        });

        assert.equal(Option.getOrThrow(answered).outcome, INBOX_ASK_ANSWER.TAKEN);
      }),
  );

  it.effect(
    "a chat ask posted before its chat row could keep it, still on a second row with no alias, is answered by that row's id",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const [root, reply] = ["5e6f7a8b", "9c0d1e2f"];
        yield* openChatThread(agent.agentId, root, reply);

        const asked = yield* post(agent, { ...SETTINGS, key: reply });
        const twinId = openAskOf(asked);
        const db = yield* Database;

        const kept = yield* db
          .select({ id: inboxMessage.id, chatId: inboxMessage.chatId })
          .from(inboxMessage)
          .where(eq(inboxMessage.itemId, asked.id));

        assert.deepEqual(kept, [{ id: twinId, chatId: null }]);

        const answered = yield* answerInboxAsk(yield* memberDb(agent.userId), asked.id, {
          answers: { ask: twinId, reply: INBOX_REPLY.DONE },
          text: "",
          clientKey: randomUUID(),
        });

        assert.equal(Option.getOrThrow(answered).outcome, INBOX_ASK_ANSWER.TAKEN);
      }),
  );

  it.effect("a read held on an agent's Inbox wakes on a reply written in the same instant", () =>
    Effect.gen(function* () {
      const agent = yield* openAgent;
      const posted = yield* post(agent);

      const reply = (text: string) =>
        Effect.flatMap(memberDb(agent.userId), (db) =>
          postInboxMessage(db, posted.id, { text, clientKey: randomUUID() }),
        );

      yield* reply("Done.");

      const first = yield* agentInboxPast(
        yield* memberDb(agent.userId),
        agent.agentId,
        INBOX_CURSOR_START,
      );

      const standing = cursorOf(
        yield* memberAgentInboxStamps(yield* memberDb(agent.userId), agent.agentId),
      );

      yield* reply("Turned it on for release branches too.");

      const held = yield* agentInboxPast(
        yield* memberDb(agent.userId),
        agent.agentId,
        first.cursor,
      );

      assert.deepEqual(
        { standing, moved: held.cursor !== first.cursor },
        { standing: first.cursor, moved: true },
      );
    }),
  );

  it.effect(
    "each reply to an item, and a reply's withdrawal, leaves it touched later than before",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const posted = yield* post(agent);
        const lastKey = randomUUID();

        const reply = (text: string, clientKey: string) =>
          Effect.map(
            Effect.flatMap(memberDb(agent.userId), (db) =>
              postInboxMessage(db, posted.id, { text, clientKey }),
            ),
            (written) => Option.getOrThrow(written).item.touched ?? -1,
          );

        const first = yield* reply("Done.", randomUUID());
        const second = yield* reply("Turned it on for release branches too.", lastKey);
        yield* withdrawInboxMessage(yield* memberDb(agent.userId), posted.id, lastKey);

        const stored = (yield* memberAgentInboxItems(
          yield* memberDb(agent.userId),
          agent.agentId,
        )).find((item) => item.id === posted.id);

        const withdrawn = stored?.touched ?? -1;

        assert.ok(
          first < second && second < withdrawn,
          `touched ${first}, ${second}, then ${withdrawn}`,
        );
      }),
  );
});
