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
import { reactManagerChat } from "@repo/database/models/manager-chat-reactions";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { expectTopicsFire, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_PAGE,
  MANAGER_CHAT_REACTION,
  MANAGER_CHAT_READ,
  type ManagerChatAuthor,
  managerChatPageOf,
} from "@repo/features/manager-chat-live";
import { eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { postInboxThread } from "../../inbox/inbox-store.js";
import { managerChatRead } from "./manager-chat.js";

/**
 * A Manager's chat as its live read answers it, over the real migrations
 * on PGlite: the statement run as raw SQL and its rows decoded as a reader
 * decodes them, beside `readManagerChatPage`, the held read. They agree on
 * a page, the newest first, which names where the next older page stands
 * until the chat's start; a message written wakes it; a teammate reads the chat, and a member of another
 * workspace reads none of it; and each message carries its reactions, counted
 * by kind, marked as the reader's where they gave one, a reaction waking it. Synthetic accounts and words.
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

/** A message the account writes to the Manager's chat, answering its id and the key it was written under. */
const say = (userId: string, agentId: string, text: string) =>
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
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: SENT_AT,
    });

    assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE);

    return { id: outcome.message.id, clientKey };
  });

/** The reactions the tests give, by kind and emoji. */
const THUMBS_UP = { kind: MANAGER_CHAT_REACTION.THUMBS_UP, emoji: "👍" };
const THUMBS_DOWN = { kind: MANAGER_CHAT_REACTION.THUMBS_DOWN, emoji: "👎" };
const TADA = { kind: "tada", emoji: "🎉" };
const EYES = { kind: "eyes", emoji: "👀" };

/** A reaction the account gives the message `minutes` after the first message was sent, as a member or, by its starter, as the Manager. */
const react = (
  userId: string,
  agentId: string,
  messageId: string,
  reaction: { readonly kind: string; readonly emoji: string },
  by: ManagerChatAuthor = MANAGER_CHAT_AUTHOR.PERSON,
  minutes = 0,
) =>
  reactManagerChat(userId, {
    agentId,
    messageId,
    by,
    ...reaction,
    reacted: true,
    now: new Date(SENT_AT.getTime() + minutes * 60_000),
  });

/** The statement run as raw SQL. */
const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

/** One page of the chat as its live read answers `reader`, as a reader decodes and draws it. */
const livePageOf = (reader: string, agentId: string, before?: number) =>
  Effect.gen(function* () {
    const asked = {
      userId: reader,
      id: agentId,
      before: before === undefined ? "" : String(before),
    };

    const statements = Option.getOrThrow(managerChatRead.statements(asked));

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_CHAT_READ.rows)({
      messages: yield* runLive(statements.messages),
      askItems: yield* runLive(statements.askItems),
      askMessages: yield* runLive(statements.askMessages),
      askFiles: yield* runLive(statements.askFiles),
    });

    return managerChatPageOf(rows);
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
            .topics({ userId: teammate, id: agentId, before: "" })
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
    "carries each message's reactions by kind with its emoji, 👍 and 👎 first and the rest as first given, marked as the reader's where they gave one and naming who else gave it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const agentId = yield* openManager(owner, workspace);
        const db = yield* Database;
        yield* db
          .update(agentTable)
          .set({ title: "Release manager" })
          .where(eq(agentTable.id, agentId));
        const { id: messageId } = yield* say(owner, agentId, "Ship the table?");
        yield* say(owner, agentId, "Unreacted");

        // Note that a reaction wakes the read on the Manager's topic, as a message does.
        yield* expectTopicsFire(
          react(owner, agentId, messageId, TADA, MANAGER_CHAT_AUTHOR.PERSON, 1),
          [[TOPIC.AGENT, agentId]],
        );
        yield* react(teammate, agentId, messageId, EYES, MANAGER_CHAT_AUTHOR.PERSON, 2);
        yield* react(teammate, agentId, messageId, TADA, MANAGER_CHAT_AUTHOR.PERSON, 3);
        yield* react(owner, agentId, messageId, THUMBS_DOWN, MANAGER_CHAT_AUTHOR.PERSON, 4);
        yield* react(teammate, agentId, messageId, THUMBS_UP, MANAGER_CHAT_AUTHOR.PERSON, 5);
        yield* react(owner, agentId, messageId, THUMBS_UP, MANAGER_CHAT_AUTHOR.AGENT, 6);

        const page = yield* livePageOf(teammate, agentId);

        assert.deepEqual(
          page.messages.map((message) => [message.text, message.reactions]),
          [
            ["Unreacted", []],
            [
              "Ship the table?",
              [
                { kind: "thumbsup", count: 2, reacted: true, emoji: "👍", by: ["Release manager"] },
                {
                  kind: "thumbsdown",
                  count: 1,
                  reacted: false,
                  emoji: "👎",
                  by: ["Dean Stratakos"],
                },
                { kind: "tada", count: 2, reacted: true, emoji: "🎉", by: ["Dean Stratakos"] },
                { kind: "eyes", count: 1, reacted: true, emoji: "👀", by: [] },
              ],
            ],
          ],
        );
      }),
  );

  it.effect("carries a reaction of any kind, by Slack's name for it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const workspace = yield* openWorkspace(owner);
      const agentId = yield* openManager(owner, workspace);
      const { id: messageId } = yield* say(owner, agentId, "Shipped.");
      yield* react(owner, agentId, messageId, THUMBS_UP, MANAGER_CHAT_AUTHOR.PERSON, 1);
      yield* react(
        owner,
        agentId,
        messageId,
        { kind: "fox_face", emoji: "🦊" },
        MANAGER_CHAT_AUTHOR.PERSON,
        2,
      );

      const kindsOn = (page: {
        readonly messages: readonly {
          readonly reactions?: readonly { readonly kind: string }[];
        }[];
      }) =>
        page.messages.map((message) => (message.reactions ?? []).map((reaction) => reaction.kind));

      assert.deepEqual(kindsOn(yield* livePageOf(owner, agentId)), [["thumbsup", "fox_face"]]);
    }),
  );
  it.effect(
    "answers the Inbox items the Manager asked on the page's messages beside them, each keyed by its message, to a teammate",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const agentId = yield* openManager(owner, workspace);
        const asked = yield* say(owner, agentId, "Cut the release?");
        yield* say(owner, agentId, "Or wait?");

        yield* postInboxThread(
          { userId: owner, taskId: null, agentId },
          { key: asked.id, title: "Cut the release?", body: "Which one?" },
        );

        const page = yield* livePageOf(teammate, agentId);

        assert.deepEqual(
          page.asks?.map((item) => [item.key, item.title]),
          [[asked.id, "Cut the release?"]],
        );
      }),
  );
});
