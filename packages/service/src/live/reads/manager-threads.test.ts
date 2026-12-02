import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { beginAgentBoot } from "@repo/database/models/agent-boot-store";
import { markAgentRead } from "@repo/database/models/agent-chat-reads";
import { recordAgentSandboxBooting } from "@repo/database/models/agent-sandboxes";
import { createAgent } from "@repo/database/models/agent-store";
import {
  MANAGER_CHAT_OUTCOME,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { markThreadRead, markThreadUnread } from "@repo/database/models/thread-reads";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { agentRead } from "@repo/database/schemas/agent-read";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  expectTopicsFire,
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MANAGER_THREADS_READ, managerThreadsPageOf } from "@repo/features/manager-threads-live";
import { eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { CODER_TOOL_SET } from "../../agents/coder-host/tool-set.js";
import { TURN_ORIGIN } from "../../core.js";
import { inboxWaitingCount } from "../../inbox/inbox-store.js";
import { markInboxAndThreadsRead } from "../../inbox/manager-threads.js";
import { managerThreadsRead } from "./manager-threads.js";

/**
 * The Manager chat threads a member is in, as the live read answers them,
 * over the real migrations on PGlite: the statements run as raw SQL and
 * decoded as a reader decodes them. A member sees the threads they wrote
 * in, are mentioned in, or are asked in, from every Manager they reach and
 * none they don't, the latest active first, each with its latest replies;
 * a thread is unread by its own mark alone, never the chat's, and mentions
 * them unread past it, whichever reply does; and Mark all as read
 * marks those threads read, leaving the chat's mark alone. Synthetic
 * accounts and words.
 */

/** An instant `minutes` past the chat's start, so each message lands in the order written. */
const at = (minutes: number) => new Date(Date.UTC(2026, 10, 24, 12, minutes));

/** A new account, as the store holds one. */
const openAccount = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

/** A Manager the account starts in the workspace. */
const openManager = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const started = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.MANAGER,
    });

    return Option.getOrThrow(started).agent.id;
  });

/** A message the account writes to the Manager's chat at `minutes`, a reply where it names the message it answers; its id. */
const say = (
  userId: string,
  agentId: string,
  text: string,
  minutes: number,
  inReplyTo: string | null = null,
) =>
  Effect.gen(function* () {
    const outcome = yield* writeManagerChatMessage(userId, {
      agentId,
      id: randomUUID().slice(0, 8),
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Someone",
      text,
      attachments: [],
      inReplyTo,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: at(minutes),
    });

    assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE);

    return outcome.message.id;
  });

/** An Inbox notice of the Manager's, keyed by a message of its chat, addressed to `addresseeId`, as a Manager's ask in its chat is kept: open, else as `answered` stands it. */
const askKeyedBy = (
  starterId: string,
  workspaceId: string,
  agentId: string,
  messageId: string,
  addresseeId: string,
  answered?: { readonly by: string },
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    yield* db.insert(inboxItem).values({
      userId: starterId,
      organizationId: workspaceId,
      agentId,
      addresseeId,
      key: messageId,
      revision: 1,
      version: INBOX_WIRE_VERSION,
      title: "Ship it?",
      needsReply: false,
      status: answered === undefined ? INBOX_STATUS.OPEN : INBOX_STATUS.ANSWERED,
      answeredBy: answered?.by ?? null,
      postedAt: at(30),
      updatedAt: at(30),
    });
  });

/** The statement run as raw SQL. */
const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

/** The newest page of the reader's threads as the live read answers it, as a reader decodes and draws it. */
const threadsOf = (reader: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerThreadsRead.statements({ userId: reader, before: "" }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_THREADS_READ.rows)({
      threads: yield* runLive(statements.threads),
      messages: yield* runLive(statements.messages),
    });

    return managerThreadsPageOf(rows).threads;
  });

/** The ids of the messages the live read carries for the reader's newest page, as delivered, before a reader keeps the latest replies alone. */
const messageIdsOf = (reader: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerThreadsRead.statements({ userId: reader, before: "" }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_THREADS_READ.rows)({
      threads: yield* runLive(statements.threads),
      messages: yield* runLive(statements.messages),
    });

    return rows.messages.map((row) => row.id);
  });

/** Whether each of the reader's threads is unread, by its root's words, the latest active first. */
const unreadOf = (reader: string) =>
  Effect.map(threadsOf(reader), (threads) =>
    threads.map((thread) => [thread.root.text, thread.unread] as const),
  );

/** Whether a write that notified `fired` wakes the reader's read, its topics looked up as `looked`. */
const wakes = (looked: readonly SyncTopic[], fired: readonly SyncTopic[]) =>
  fired.some(([kind, id]) => looked.some((topic) => topic[0] === kind && topic[1] === id));

it.layer(getTestDB())("the Manager chat threads a member is in", (it) => {
  it.effect(
    "lists the threads they wrote in, are mentioned in, or are asked in, across their Managers, the latest active first, and none of a Manager they can't open",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const first = yield* openManager(owner, workspace);
        const second = yield* openManager(owner, workspace);
        const elsewhere = yield* openManager(outsider, yield* openWorkspace(outsider));
        const mention = `[@Charles Pan](https://vespin.dev/stage/person/${reader})`;

        const wrote = yield* say(owner, first, "Wrote in", 0);
        yield* say(reader, first, "Reply 1", 1, wrote);

        for (const minutes of [2, 3, 4])
          yield* say(owner, first, `Reply ${minutes}`, minutes, wrote);

        const mentioned = yield* say(owner, second, `Mentioned ${mention}`, 5);
        yield* say(owner, second, "Noted", 6, mentioned);
        const asked = yield* say(owner, second, "Asked", 7);
        const askedReply = yield* say(owner, second, "Can you approve?", 9, asked);
        yield* askKeyedBy(owner, workspace, second, askedReply, reader);
        const notIn = yield* say(owner, first, "Not in", 8);
        yield* say(owner, first, "Still not", 10, notIn);
        yield* say(reader, first, "No replies", 11);
        const hidden = yield* say(outsider, elsewhere, `Elsewhere ${mention}`, 12);
        yield* say(outsider, elsewhere, "Hidden", 13, hidden);

        const threads = yield* threadsOf(reader);

        assert.deepEqual(
          threads.map((thread) => [thread.agentId, thread.root.text, thread.replyCount]),
          [
            [second, "Asked", 1],
            [second, `Mentioned ${mention}`, 1],
            [first, "Wrote in", 4],
          ],
        );
        assert.deepEqual(
          threads.at(-1)?.replies.map((reply) => reply.text),
          ["Reply 2", "Reply 3", "Reply 4"],
        );

        // Note that the read is woken by a write to either Manager's chat, and by none of a Manager the reader can't open.
        const looked = managerThreadsRead.topics({ userId: reader, before: "" });
        const topics = Effect.isEffect(looked) ? yield* looked : looked;
        const agentTopics = topics.flatMap(([kind, id]) => (kind === TOPIC.AGENT ? [id] : []));

        assert.deepEqual(agentTopics.toSorted(), [first, second].toSorted());
      }),
  );

  it.effect(
    "is woken by a message of a Manager made since its topics were looked up, and by none of a coding agent's turn, sandbox, or boot in the workspace",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const looked = managerThreadsRead.topics({ userId: reader, before: "" });
        const topics = Effect.isEffect(looked) ? yield* looked : looked;

        // Note that the Manager is made after the read looked its Managers up, so only its workspace's Manager chats can wake it.
        const manager = yield* openManager(owner, workspace);

        const chat: readonly SyncTopic[] = [
          [TOPIC.AGENT, manager],
          [TOPIC.WORKSPACE_MANAGER_CHATS, workspace],
        ];

        const root = yield* expectTopicsFire(say(owner, manager, "First", 0), chat);
        yield* expectTopicsFire(say(owner, manager, "Reply", 1, root.value), chat);

        assert.ok(wakes(topics, chat), "a new Manager's chat wakes the read");

        const agentId = yield* openAgentOnOwnTask(owner, workspace);
        const db = yield* Database;

        const [row] = yield* db
          .select({ conversationId: agentTable.conversationId, taskId: agentTable.taskId })
          .from(agentTable)
          .where(eq(agentTable.id, agentId));

        const { conversationId, taskId } = row ?? assert.fail("the agent has no conversation");
        assert.ok(taskId !== null, "the agent stands on a task");

        const agent: readonly SyncTopic[] = [
          [TOPIC.AGENT, agentId],
          [TOPIC.TASK, taskId],
          [TOPIC.WORKSPACE, workspace],
        ];

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

        for (const [write, fired] of [
          [
            writer.enqueueTurn(
              { userId: owner, conversationId },
              { turnId: randomUUID(), origin: TURN_ORIGIN.TYPED, runtimeTurnId: "turn_0" },
            ),
            [[TOPIC.CONVERSATION, conversationId], ...agent],
          ],
          [recordAgentSandboxBooting(agentId, `agent-sandbox-${randomUUID()}`, at(2)), agent],
          [beginAgentBoot(agentId, at(3), undefined), agent],
        ] as const) {
          yield* expectTopicsFire(write, fired);
          assert.ok(
            !wakes(topics, fired),
            "a coding agent's write wakes none of the read's topics",
          );
        }
      }),
  );

  it.effect(
    "keeps the reader in the thread of an ask they answered or a root that asks them before any reply, carrying its older asking reply, waiting on them for none, and shows another member none of it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const teammate = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        yield* joinWorkspace(workspace, teammate);
        const agentId = yield* openManager(owner, workspace);

        // A root asking the reader, answered by them, with no reply in the chat.
        const picked = yield* say(owner, agentId, "Pick one", 0);
        yield* askKeyedBy(owner, workspace, agentId, picked, reader, { by: reader });

        // A reply asking the owner, which the reader answered, pushed out of the latest three.
        const release = yield* say(owner, agentId, "Release", 1);
        const asking = yield* say(owner, agentId, "Approve?", 2, release);
        yield* askKeyedBy(owner, workspace, agentId, asking, owner, { by: reader });

        for (const minutes of [3, 4, 5])
          yield* say(owner, agentId, `Later ${minutes}`, minutes, release);

        // A root asking the reader, still open, before any reply.
        const open = yield* say(owner, agentId, "Ship it?", 6);
        yield* askKeyedBy(owner, workspace, agentId, open, reader);

        const threads = yield* threadsOf(reader);

        assert.deepEqual(
          threads.map((one) => [one.root.text, one.replyCount, one.mentionsUnread]),
          [
            ["Ship it?", 0, false],
            ["Release", 4, false],
            ["Pick one", 0, false],
          ],
        );
        assert.ok((yield* messageIdsOf(reader)).includes(asking));

        // Note that an answered ask lists its thread and nothing more: only the open one waits on the reader.
        assert.equal(yield* inboxWaitingCount(reader, at(60).getTime()), 1);

        assert.deepEqual(yield* threadsOf(teammate), []);
        assert.deepEqual(yield* messageIdsOf(teammate), []);

        // Note that Mark all as read reads a thread of no reply through its root.
        yield* markInboxAndThreadsRead(reader, workspace);
        assert.deepEqual(
          (yield* threadsOf(reader)).map((one) => one.unread),
          [false, false, false],
        );
      }),
  );

  it.effect("reads a thread unread by its own mark alone, never by its whole chat's", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const reader = yield* openAccount("Charles Pan");
      const workspace = yield* openWorkspace(owner);
      yield* joinWorkspace(workspace, reader);
      const agentId = yield* openManager(owner, workspace);
      const kept = yield* say(reader, agentId, "Kept", 0);
      yield* say(owner, agentId, "Kept reply", 1, kept);
      const moved = yield* say(reader, agentId, "Moved", 2);
      yield* say(owner, agentId, "Moved reply", 3, moved);
      // Note that a root someone else wrote, mentioning the reader, is the chat's message: it makes its thread neither unread nor a mention.
      const toldText = `Told [@Charles Pan](https://vespin.dev/stage/person/${reader})`;
      const told = yield* say(owner, agentId, toldText, 4);
      yield* say(reader, agentId, "On it", 4, told);

      assert.deepEqual(yield* unreadOf(reader), [
        [toldText, false],
        ["Moved", true],
        ["Kept", true],
      ]);

      // Note that reading the whole chat past every reply leaves a thread with no mark of its own unread.
      yield* markAgentRead(reader, agentId, at(5));
      yield* say(owner, agentId, "Moved again", 6, moved);

      assert.deepEqual(yield* unreadOf(reader), [
        ["Moved", true],
        [toldText, false],
        ["Kept", true],
      ]);

      const thread = (threadId: string) => ({ agentId, kind: THREAD_KIND.MANAGER_CHAT, threadId });
      yield* markThreadRead(reader, thread(moved), at(7));
      yield* markThreadUnread(reader, thread(kept), at(0));

      const threads = yield* threadsOf(reader);

      assert.deepEqual(
        threads.map((one) => [one.root.id, one.unread, one.mentionsUnread, one.markedUnread]),
        [
          [moved, false, false, false],
          [told, false, false, false],
          [kept, true, false, true],
        ],
      );
    }),
  );

  it.effect(
    "says a thread mentions the reader unread where a reply older than those its row carries mentions them, until they read past it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const agentId = yield* openManager(owner, workspace);
        const mention = `[@Charles Pan](https://vespin.dev/stage/person/${reader})`;
        const root = yield* say(owner, agentId, "Release", 0);
        yield* say(owner, agentId, `${mention} can you check?`, 1, root);

        // Note that three later replies push the mention out of those the row carries.
        for (const minutes of [2, 3, 4])
          yield* say(owner, agentId, `Later ${minutes}`, minutes, root);

        const mentionsOf = () =>
          Effect.map(threadsOf(reader), (threads) => threads.map((one) => one.mentionsUnread));

        assert.deepEqual(yield* mentionsOf(), [true]);

        yield* markThreadRead(
          reader,
          { agentId, kind: THREAD_KIND.MANAGER_CHAT, threadId: root },
          at(5),
        );
        assert.deepEqual(yield* mentionsOf(), [false]);
      }),
  );

  it.effect(
    "marks every unread thread read on Mark all as read, the chat's own mark left as it stands",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const agentId = yield* openManager(owner, workspace);
        const root = yield* say(reader, agentId, "Thread", 0);
        yield* say(owner, agentId, "Reply", 1, root);

        assert.equal((yield* markInboxAndThreadsRead(reader, workspace)).marked, 1);
        assert.deepEqual(yield* unreadOf(reader), [["Thread", false]]);

        const db = yield* Database;
        const chatMarks = yield* db.select().from(agentRead).where(eq(agentRead.userId, reader));

        assert.deepEqual(chatMarks, []);
      }),
  );
});
