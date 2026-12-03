import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import type { AttachmentBody } from "@repo/database/models/attachment-body";
import { createAutomation } from "@repo/database/models/automation-store";
import { createTask, updateTask } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openChiefOfStaff,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { ACCOUNT_INBOX_REPOSITORYLESS } from "@repo/features/account-inbox-wire";
import { AGENT_ATTACHMENT_TYPE, type AgentAttachment } from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_SCOPE,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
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
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import { TASK_STATUS } from "@repo/features/task-wire";
import { eq, inArray } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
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
  memberAgentInboxItems,
  postInboxMessage,
  postInboxThread,
  readInboxAttachment,
  readInboxItem,
  readInboxItemHome,
  remindInboxItem,
  taskInboxItems,
  withdrawInboxAnswer,
} from "../../inbox/inbox-store.js";
import { accountInboxRead } from "../../live/reads/account-inbox.js";
import { inboxItemsRead } from "../../live/reads/inbox-items.js";
import { agentInboxRead, taskInboxRead } from "../../live/reads/scope-inbox.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { accountInboxPast } from "./inbox-page.js";

/**
 * The developer's inbox as the store keeps it, through its public functions
 * against a real dialect: a post under a key is one item, a post under the
 * same key writes it again and opens it, a close takes it back, an answer
 * is taken only at the revision it names while the item is open and can be
 * withdrawn under its key, a read keeps every open item however many others
 * changed, every member of the task's workspace reads and answers the items
 * of an agent any of them started, a member writes
 * on an item's thread whatever its status, which moves the item's last
 * change and nothing else of it, and nothing of a workspace the account is
 * not in is read or written. Over the sync hub, a task's, an agent's, and the account's held reads
 * each answer an agent's post within a coalesce window.
 *
 * Synthetic accounts, tasks, and words throughout.
 */

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

/** An account with one task and one agent started on it, and the workspace the task is in. */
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

/** An instant two items are both last touched at, to tie them. */
const TIED_AT = Date.parse("2026-10-15T09:00:00.123Z");

/** A post as the agent's tool hands one to the store. */
type InboxThreadPost = Parameters<typeof postInboxThread>[1];

/** A post that asks the developer to do something by hand, and waits on no word back. */
const SETTINGS = {
  key: "branch-protection",
  title: "Require a review on main",
  body: "Turn on a required review for `main` in the repository's settings.",
  ask: { type: INBOX_ASK.DO, steps: [] },
  needsReply: false,
} as const satisfies InboxThreadPost;

/** The agent's post written, the item it stands as. */
const post = (agent: InboxAgent, write: InboxThreadPost = SETTINGS) =>
  Effect.map(postInboxThread(agent, write), Result.getOrThrow);

/** The message whose ask the item holds open, by id; none where it holds none open. */
const openAskOf = (item: Pick<InboxItem, "thread">) =>
  item.thread?.find((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN)?.id ?? "";

/**
 * A member's Done on the ask the item, as it was last shown to them, holds
 * open, under the key given: the item as the answer leaves it, with the
 * transaction it was taken in; nothing where the answer was not taken.
 */
const answerDone = (
  userId: string,
  item: Pick<InboxItem, "id" | "thread">,
  clientKey: string = randomUUID(),
  files?: readonly AgentAttachment[],
) =>
  Effect.map(
    answerInboxAsk(userId, item.id, {
      answers: { ask: openAskOf(item), reply: INBOX_REPLY.DONE },
      text: "",
      clientKey,
      files,
    }),
    Option.flatMap(({ item: answered, outcome, txid }) =>
      outcome === INBOX_ASK_ANSWER.TAKEN
        ? Option.some<InboxItemWritten>(txid === undefined ? answered : { ...answered, txid })
        : Option.none(),
    ),
  );

/** The member's message on an item's thread that carries an answer. */
const answeringOf = (item: Pick<InboxItem, "thread">) =>
  item.thread?.find((message) => message.answers !== undefined);

/** A file as an answer carries it: its name, its type, and its bytes in base64. */
const attached = (
  name: string,
  mediaType: AgentAttachment["mediaType"],
  bytes: Uint8Array,
): AgentAttachment => ({ name, mediaType, data: Buffer.from(bytes).toString("base64") });

const TRACE = new TextEncoder().encode("TypeError: invite is undefined\n");
const SHOT = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** A workspace automation of the account's on a task of the workspace, which its runs start agents beside. */
const openAutomation = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, { name: "Flaky tests" });
    yield* updateTask(userId, task.id, { organizationId: workspaceId });

    const made = yield* createAutomation(userId, {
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

/** An account's workspace with one agent started in it on a task of its own, as an automation's run starts one, by an automation of the account's where asked. */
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

/** A live statement run as Realtime runs it, its SQL and its values as they are, and its rows read back under the schema the desktop decodes them with. */
const runLive = <Row, Encoded>(statement: LiveStatement, schema: Schema.Codec<Row, Encoded>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql.unsafe(statement.sql, [...statement.params]);

    return yield* Schema.decodeUnknownEffect(Schema.Array(schema))(rows);
  });

/** What waits across the account as the desktop builds it from the live rows, at the instant the held read was read. */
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
        agents: yield* runLive(parts.agents, declared.agents.row),
        failedRuns: yield* runLive(parts.failedRuns, declared.failedRuns.row),
      },
      readAt,
    );
  });

/** The ids the account's items read carries as the desktop decodes its rows: those it stamps, and those it carries whole, read since the instants given. */
const accountItemIdsOf = (userId: string, since: number, settledSince: number) =>
  Effect.gen(function* () {
    const parts = Option.getOrThrow(
      inboxItemsRead.statements({
        userId,
        since: String(since),
        threads: "",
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

/** A root of the agent's chat and a reply in its thread, as a Manager's chat keeps them, under the ids given. */
const openChatThread = (agentId: string, rootId: string, replyId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const message = (id: string, threadRoot: string | null) => ({
      agentId,
      id,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorName: "Manager",
      text: "Which name should the invite email use?",
      threadRoot,
      clientKey: randomUUID(),
      createdAt: new Date("2026-11-29T20:00:00Z"),
    });

    yield* db.insert(managerChatMessage).values(message(rootId, null));
    yield* db.insert(managerChatMessage).values(message(replyId, rootId));
  });

/** The agent's item under the key, with the status of each ask its thread holds. */
const askStatusesOf = (agent: InboxAgent, key: string) =>
  Effect.map(agentInboxItemOfKey(agent, key), (found) => {
    const item = Option.getOrThrow(found);
    const asks = (item.thread ?? []).flatMap((message) => message.ask?.status ?? []);

    return { status: item.status, asks };
  });

/** The Blob store every attachment the suite keeps stands in. */
const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("the inbox store", (it) => {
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

        assert.deepEqual(Option.getOrThrow(yield* readInboxItemHome(teammate, posted.id)), {
          agentId: agent.agentId,
          taskId: null,
          workspaceId,
        });
        assert.equal(posted.waitsOn?.userId, userId);
        assert.deepEqual(
          (yield* memberAgentInboxItems(teammate, agent.agentId)).map((item) => item.id),
          [posted.id],
        );
        assert.ok(Option.isNone(yield* readInboxItem(outsider, posted.id)));
        assert.ok(Option.isNone(yield* readInboxItemHome(outsider, posted.id)));
        assert.deepEqual(yield* memberAgentInboxItems(outsider, agent.agentId), []);
        assert.deepEqual(yield* accountItemIdsOf(teammate, 0, 0), {
          stamps: [posted.id],
          items: [posted.id],
        });

        // Note that what waits across the account, which the Dock and the tab's title count, waits on its starter as a task's thread does.
        const waiting = yield* liveAnswerOf(userId, 0);

        assert.deepEqual(
          waiting.items.map(({ id, taskId, waitsOn }) => ({ id, taskId, waitsOn })),
          [{ id: posted.id, taskId: null, waitsOn: userId }],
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
              item: Option.isSome(yield* readInboxItem(reader, posted.id)),
              agent: (yield* memberAgentInboxItems(reader, agent.agentId)).length,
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
        // The teammate's message on the open item, with a file, leaves it read for them and unread for its starter.
        yield* TestClock.adjust(Duration.seconds(1));
        assert.ok(
          Option.isSome(
            yield* postInboxMessage(teammate, open.id, {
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

          const ofAgent = Option.getOrThrow(
            agentInboxRead.statements({ userId: reader, id: agent.agentId }),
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

          assert.deepEqual(yield* liveOf(plan), yield* taskInboxItems(reader, agent.taskId ?? ""));
          assert.deepEqual(
            yield* liveOf(ofAgent),
            yield* memberAgentInboxItems(reader, agent.agentId),
          );
        }

        const read = yield* taskInboxItems(teammate, agent.taskId ?? "");
        const openOf = (items: typeof read) => items.find((item) => item.id === open.id);
        assert.equal(openOf(read)?.unread, false, "the teammate wrote on it last");
        assert.equal(openOf(yield* taskInboxItems(agent.userId, agent.taskId ?? ""))?.unread, true);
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
        // Two items touched in one millisecond, as the store writes every instant, so the held read's SQL order and the live read's own break the tie by id alike.
        yield* Database.use((db) =>
          db
            .update(inboxItem)
            .set({ updatedAt: new Date(TIED_AT) })
            .where(inArray(inboxItem.id, [first.id, second.id])),
        );
        // Read by the agent's starter and not by the teammate, so the two read it apart.
        assert.ok(yield* markInboxItemRead(onTask.agent.userId, first.id));
        // A second task of the starter's, settled, whose agent asks on it after, which the Inbox lists like any other.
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
          const held = yield* accountInboxPast(reader, INBOX_CURSOR_START);
          const live = yield* liveAnswerOf(reader, held.readAt);
          // Each read keeps a cursor of its own, which the other never reads.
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
        const read = yield* accountInboxPast(teammate, INBOX_CURSOR_START);
        assert.equal(read.items.length + (read.taskless?.length ?? 0), 4);

        const unreadOf = (answer: typeof read) =>
          answer.items.find((item) => item.id === first.id)?.unread;

        assert.equal(unreadOf(read), true, "the teammate has not read it");
        assert.equal(unreadOf(yield* accountInboxPast(owner, INBOX_CURSOR_START)), false);
      }),
  );

  // Note that the waiting count is one rule written twice: the service's SQL
  // a push's badge and a Live Activity count by (`inboxWaitingCount`), and
  // the reader's own, which the desktop's Dock and the Inbox count by
  // (`waitsOnReaderNow`). The same items run through both, so a change to
  // one alone (a reminder still ahead read as due, an ask addressed to
  // someone else counted, a closed one counted) fails here, rather than as
  // a badge that disagrees with the Inbox it opens.
  it.effect("count what waits on the reader alike in SQL and as the reader counts it", () =>
    Effect.gen(function* () {
      const { agent, workspaceId } = yield* openAgentIn;
      const reader = agent.userId;
      const teammate = yield* openUser;
      yield* joinWorkspace(workspaceId, teammate);
      const hour = Duration.toMillis(Duration.hours(1));
      yield* post(agent, { ...SETTINGS, key: "waits" });
      yield* post(agent, { ...SETTINGS, key: "teammate", addresseeId: teammate });
      const later = yield* post(agent, { ...SETTINGS, key: "later" });
      const due = yield* post(agent, { ...SETTINGS, key: "due" });
      yield* post(agent, { ...SETTINGS, key: "closed" });
      yield* closeInboxItem(agent, "closed", "Did it myself.");
      yield* TestClock.adjust(Duration.hours(2));
      const now = yield* Clock.currentTimeMillis;
      assert.ok(yield* remindInboxItem(reader, later.id, new Date(now + hour)));
      assert.ok(yield* remindInboxItem(reader, due.id, new Date(now - hour)));

      const counted = inboxRowsOf(yield* taskInboxItems(reader, agent.taskId)).filter((item) =>
        waitsOnReaderNow(item, reader, now),
      ).length;

      // The ask addressed to no one, and the one whose reminder came due.
      assert.equal(yield* inboxWaitingCount(reader, now), 2, "the service's count");
      assert.equal(counted, 2, "the reader's count");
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
          answeringOf(Option.getOrThrow(yield* readInboxItem(teammate, id)).item),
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
          const read = Option.getOrThrow(yield* readInboxItem(reader, id)).item;
          assert.deepEqual(answeringOf(read)?.files, kept);

          const found: Option.Option<{
            readonly contentType: string;
            readonly body: AttachmentBody;
          }> = yield* readInboxAttachment(reader, id, trace.attachmentId);

          const served: { readonly contentType: string; readonly body: AttachmentBody } =
            Option.getOrThrow(found);

          assert.equal(served.contentType, AGENT_ATTACHMENT_TYPE.TEXT);
          assert.deepEqual(new Uint8Array(blobs.bytesOf(served.body)), TRACE);
        }

        assert.ok(Option.isNone(yield* readInboxAttachment(outsider, id, shot.attachmentId)));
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
        assert.ok(Option.isNone(yield* withdrawInboxAnswer(agent.userId, id, randomUUID())));
        const reopened = Option.getOrThrow(yield* withdrawInboxAnswer(agent.userId, id, key));
        assert.equal(reopened.status, INBOX_STATUS.OPEN);
        yield* closeInboxItem(agent, SETTINGS.key, "Did it myself.");
        assert.ok(
          Option.isNone(yield* answerDone(agent.userId, reopened)),
          "a closed item takes no answer",
        );
        assert.deepEqual(yield* taskInboxItems(other, agent.taskId), []);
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
          (yield* taskInboxItems(teammate, agent.taskId)).map((each) => each.id),
          [id],
        );
        assert.ok(Option.isSome(yield* readInboxItem(teammate, id)));
        const key = randomUUID();
        assert.equal(
          Option.getOrUndefined(yield* answerDone(teammate, posted, key))?.status,
          INBOX_STATUS.ANSWERED,
        );
        assert.equal(
          Option.getOrUndefined(yield* withdrawInboxAnswer(teammate, id, key))?.status,
          INBOX_STATUS.OPEN,
        );

        const posted2 = yield* post(agent, { ...SETTINGS, key: "still-open" });
        // The first item stands open again since its answer was withdrawn.
        assert.deepEqual(
          (yield* accountWaitingItems(teammate)).map((each) => each.id).sort(),
          [id, posted2.id].sort(),
        );
        assert.deepEqual(
          (yield* accountWaitingItems(teammate)).map((each) => each.startedBy),
          [agent.userId, agent.userId],
          "the teammate's read names who started the agent, whom it asks",
        );
        assert.deepEqual(
          (yield* accountInboxTasks(teammate)).map((each) => each.taskId),
          [agent.taskId],
        );
        assert.deepEqual(yield* accountWaitingItems(stranger), []);
        assert.deepEqual(yield* accountInboxTasks(stranger), []);

        assert.deepEqual(yield* taskInboxItems(stranger, agent.taskId), []);
        assert.ok(Option.isNone(yield* readInboxItem(stranger, id)));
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

        // The App reaches the agent for every member, so only its task's visibility keeps it from the teammate.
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

        // The task moves onto its owner's own token, which the teammate keeps none to read through.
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
        // Addressed to nobody on a task assigned to nobody, the ask waits on its starter all the same.
        const posted = yield* post(agent);
        assert.deepEqual(
          (yield* agentInboxItems(agent)).map((each) => each.id),
          [posted.id],
          "the agent reads its own ask, as it acts as itself",
        );

        const seen = (userId: string) =>
          Effect.gen(function* () {
            const account = yield* accountInboxPast(userId, INBOX_CURSOR_START);

            return {
              item: Option.isSome(yield* readInboxItem(userId, posted.id)),
              task: (yield* taskInboxItems(userId, task.id)).length,
              agent: (yield* memberAgentInboxItems(userId, agent.agentId)).length,
              account: account.items.length + account.tasks.length,
              stamps: (yield* accountWaitingStamps(userId)).length,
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

        // A notice as the member reads it, then a moment later the write and its drawing, each as their status, standing, and place in the Inbox.
        const drawnAndWritten = <E, R>(
          key: string,
          draw: (item: InboxItem, now: number) => InboxItem,
          write: (item: InboxItem) => Effect.Effect<Option.Option<InboxItem>, E, R>,
        ) =>
          Effect.gen(function* () {
            yield* post(agent, { ...notice, key });
            yield* TestClock.adjust(Duration.seconds(1));
            const posted = yield* agentInboxItemOfKey(agent, key);
            const read = yield* readInboxItem(agent.userId, Option.getOrThrow(posted).id);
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
                postInboxMessage(agent.userId, item.id, {
                  text: "Thanks.",
                  clientKey: randomUUID(),
                  ...(revision ? { revision: item.revision } : undefined),
                }),
                Option.map((messaged) => messaged.item),
              ),
          );

        const acknowledged = yield* drawnAndWritten(
          "acknowledged",
          (item, now) => acknowledgedNow(item, reader, now),
          (item) => acknowledgeInboxItem(agent.userId, item.id, item.revision, randomUUID()),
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
});
