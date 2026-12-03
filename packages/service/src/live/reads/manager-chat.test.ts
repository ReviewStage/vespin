import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import {
  MANAGER_CHAT_OUTCOME,
  readManagerChatPage,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { expectTopicsFire, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_PAGE,
  MANAGER_CHAT_PAGING,
  MANAGER_CHAT_READ,
  MANAGER_CHAT_THREAD_READ,
  MANAGER_CHAT_TOP_PAGE,
  type ManagerChatPaging,
  managerChatPageOf,
  managerChatThreadPageOf,
} from "@repo/features/manager-chat-live";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { managerChatRead, managerChatThreadRead } from "./manager-chat.js";

/**
 * A Manager's chat as its live read answers it, over the real migrations
 * on PGlite: the statement run as raw SQL and its rows decoded as a reader
 * decodes them, beside `readManagerChatPage`, the held read. They agree on
 * a page, the newest first, which names where the next older page stands
 * until the chat's start; a message written wakes it; a teammate reads the chat, and a member of another
 * workspace reads none of it; and each message carries its reactions, counted
 * by kind, marked as the reader's where they gave one, a reaction waking it.
 * A reader asking it paged by the chat's own messages is answered those
 * alone, `MANAGER_CHAT_TOP_PAGE` a page, each with its thread's summary; and
 * a thread is read whole on its own read, by a teammate and by no member of
 * another workspace. Synthetic accounts and words.
 */

const SENT_AT = new Date("2026-11-24T12:00:00Z");

/** A new account under `name`, as the store holds one. */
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

/** A message the account writes to the Manager's chat, in the thread of `inReplyTo` where it names one, answering its id and the key it was written under. */
const say = (userId: string, agentId: string, text: string, inReplyTo: string | null = null) =>
  Effect.gen(function* () {
    const clientKey = randomUUID();

    const outcome = yield* writeManagerChatMessage(userId, {
      agentId,
      id: randomUUID().slice(0, 8),
      clientKey,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Dean Stratakos",
      text,
      attachments: [{ id: randomUUID(), mediaType: "image/png", caption: "The funnel" }],
      inReplyTo,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: SENT_AT,
    });

    assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE);

    return { id: outcome.message.id, clientKey };
  });

/** The statement run as raw SQL. */
const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

/** One page of the chat as its live read answers `reader`, paged as it asks (`paging`), as a reader decodes and draws it. */
const livePageOf = (reader: string, agentId: string, before?: number, paging?: ManagerChatPaging) =>
  Effect.gen(function* () {
    const asked = {
      userId: reader,
      id: agentId,
      before: before === undefined ? "" : String(before),
      paging: paging ?? "",
    };

    const statements = Option.getOrThrow(managerChatRead.statements(asked));

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_CHAT_READ.rows)({
      messages: yield* runLive(statements.messages),
      askItems: yield* runLive(statements.askItems),
      askMessages: yield* runLive(statements.askMessages),
      askFiles: yield* runLive(statements.askFiles),
    });

    return managerChatPageOf(rows, paging);
  });

/** One page of a thread of the chat, under `root`, as its live read answers `reader`. */
const liveThreadOf = (reader: string, agentId: string, root: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerChatThreadRead.statements({ userId: reader, id: agentId, root, before: "" }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_CHAT_THREAD_READ.rows)({
      messages: yield* runLive(statements.messages),
      root: yield* runLive(statements.root),
      askItems: yield* runLive(statements.askItems),
      askMessages: yield* runLive(statements.askMessages),
      askFiles: yield* runLive(statements.askFiles),
    });

    return managerChatThreadPageOf(rows);
  });

it.layer(getTestDB())("a Manager's chat followed live", (it) => {
  it.effect(
    "answers the held read's page newest first, then the older page before it, to a teammate, and nothing to a member of another workspace",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const agentId = yield* openManager(owner, workspace);
        // Note that the outsider keeps a Manager of their own, so they read as a member of a workspace, only not this one.
        yield* openManager(outsider, yield* openWorkspace(outsider));

        // Note that a message written wakes the read on the Manager's topic, which it is held on, and names its workspace's Manager chats for the members' threads.
        const chatTopic: SyncTopic = [TOPIC.AGENT, agentId];

        const first = yield* expectTopicsFire(say(owner, agentId, "Message 0"), [
          chatTopic,
          [TOPIC.WORKSPACE_MANAGER_CHATS, workspace],
        ]);

        assert.ok(
          managerChatRead
            .topics({ userId: teammate, id: agentId, before: "", paging: "" })
            .some((topic) => topic[0] === chatTopic[0] && topic[1] === chatTopic[1]),
        );
        const written = [first.value];

        for (let index = 1; index < MANAGER_CHAT_PAGE + 2; index += 1) {
          written.push(yield* say(owner, agentId, `Message ${index}`));
        }

        const newestFirst = written.toReversed();
        const newest = yield* livePageOf(teammate, agentId);

        const held = yield* readManagerChatPage(owner, agentId, { limit: MANAGER_CHAT_PAGE });

        // Note that each message carries the key it was written under, which a reader's message on its way is held by.
        assert.deepEqual(
          newest.messages.map((message) => message.clientKey),
          newestFirst.slice(0, MANAGER_CHAT_PAGE).map((message) => message.clientKey),
        );
        assert.deepEqual(
          newest.messages.map(({ clientKey: _key, ...message }) => message),
          held.map((message) => ({
            ...message,
            attachments: [...message.attachments],
            createdAt: message.createdAt.getTime(),
            editedAt: message.editedAt?.getTime() ?? null,
            reactions: [],
          })),
        );
        assert.deepEqual(
          newest.messages.map((message) => message.id),
          newestFirst.slice(0, MANAGER_CHAT_PAGE).map((message) => message.id),
        );

        assert.ok(newest.before !== undefined);
        const older = yield* livePageOf(teammate, agentId, newest.before);

        assert.deepEqual(
          older.messages.map((message) => message.id),
          newestFirst.slice(MANAGER_CHAT_PAGE).map((message) => message.id),
        );
        assert.equal(older.before, undefined);

        assert.deepEqual(yield* livePageOf(outsider, agentId), { messages: [], asks: [] });
      }),
  );

  it.effect(
    "answers a reader paging by the chat's own messages those alone, each with its thread's summary, and a thread whole on its own read, to no member of another workspace",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        yield* openManager(outsider, yield* openWorkspace(outsider));
        const agentId = yield* openManager(owner, workspace);

        // The oldest two of the chat's own messages, the second's thread answered by both members, a page of the chat's own messages after them, and a late reply in the oldest's thread.
        const oldest = yield* say(owner, agentId, "Message 0");
        const second = yield* say(owner, agentId, "Message 1");

        const replies = [
          yield* say(owner, agentId, "Reply 0", second.id),
          yield* say(teammate, agentId, "Reply 1", second.id),
          yield* say(owner, agentId, "Reply 2", second.id),
        ];

        const newer = [];

        for (let index = 2; index < MANAGER_CHAT_TOP_PAGE + 2; index += 1) {
          newer.push(yield* say(owner, agentId, `Message ${String(index)}`));
        }

        yield* say(teammate, agentId, "Late reply", oldest.id);

        // The Manager asks the teammate on the second reply of the second's thread.
        const db = yield* Database;

        yield* db.insert(inboxItem).values({
          userId: owner,
          organizationId: workspace,
          agentId,
          addresseeId: teammate,
          key: replies[1]?.id ?? "",
          revision: 1,
          version: INBOX_WIRE_VERSION,
          title: "Ship it?",
          needsReply: true,
          status: INBOX_STATUS.OPEN,
          answeredBy: null,
          postedAt: SENT_AT,
          updatedAt: SENT_AT,
        });

        const newest = yield* livePageOf(teammate, agentId, undefined, MANAGER_CHAT_PAGING.TOP);

        assert.deepEqual(
          newest.messages.map((message) => message.id),
          newer.toReversed().map((message) => message.id),
          "the newest page holds a page of the chat's own messages and none of the replies",
        );
        assert.ok(newest.before !== undefined);
        const older = yield* livePageOf(teammate, agentId, newest.before, MANAGER_CHAT_PAGING.TOP);
        const at = SENT_AT.getTime();

        assert.deepEqual(
          older.messages.map(({ id, thread }) => ({ id, thread })),
          [
            {
              id: second.id,
              thread: {
                count: 3,
                lastAt: at,
                repliers: [
                  {
                    kind: MANAGER_CHAT_AUTHOR.PERSON,
                    userId: owner,
                    name: "Dean Stratakos",
                    firstAt: at,
                  },
                  {
                    kind: MANAGER_CHAT_AUTHOR.PERSON,
                    userId: teammate,
                    name: "Dean Stratakos",
                    firstAt: at,
                  },
                ],
                asked: [replies[1]?.id],
              },
            },
            {
              id: oldest.id,
              thread: {
                count: 1,
                lastAt: at,
                repliers: [
                  {
                    kind: MANAGER_CHAT_AUTHOR.PERSON,
                    userId: teammate,
                    name: "Dean Stratakos",
                    firstAt: at,
                  },
                ],
                asked: [],
              },
            },
          ],
          "each of the chat's own messages carries its thread's summary, its repliers in the order they first replied",
        );
        assert.equal(older.before, undefined);
        assert.deepEqual(
          older.asks?.map((item) => item.key),
          [replies[1]?.id],
          "an ask on a reply rides on the page that summarizes its thread",
        );

        const thread = yield* liveThreadOf(teammate, agentId, second.id);

        assert.deepEqual(
          [...thread.messages.map((message) => message.id), thread.root?.id],
          [...replies.toReversed(), second].map((message) => message.id),
          "a thread's read holds its replies, newest first, and its root apart",
        );

        assert.equal(
          thread.root?.thread?.count,
          replies.length,
          "its root summarizes the whole thread",
        );

        const named = yield* liveThreadOf(teammate, agentId, replies[0]?.id ?? "");

        assert.deepEqual(
          [...named.messages.map((message) => message.id), named.root?.id],
          [...replies.toReversed(), second].map((message) => message.id),
          "a thread's read named by one of its replies, as a link to it names it, reads the thread it stands in",
        );

        const outside = yield* liveThreadOf(outsider, agentId, second.id);

        assert.deepEqual([outside.messages, outside.root], [[], undefined]);
      }),
  );
});
