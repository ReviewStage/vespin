import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { user } from "../../schemas/auth.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { managerChatReaction } from "../../schemas/manager-chat-reaction.js";
import {
  getTestDB,
  joinWorkspace,
  messagePinsOf,
  openAccount,
  openAgentOnOwnTask,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { MANAGER_CHAT_OUTCOME, writeManagerChatMessage } from "../manager-chat-messages.js";
import { pinMessage } from "../manager-chat-pins.js";
import {
  MANAGER_CHAT_REACTION_OUTCOME,
  type MessageReactionWrite,
  reactManagerChat,
  reactMessage,
  readManagerChatReactions,
  readMemberReactionsSince,
  readTranscriptReactions,
} from "../manager-chat-reactions.js";

const SAID_AT = new Date("2026-12-07T12:00:00Z");
const REACTED_AT = new Date("2026-12-07T13:00:00Z");

const named = (userId: string, name: string) =>
  Effect.flatMap(Database, (db) => db.update(user).set({ name }).where(eq(user.id, userId)));

const messageOf = (itemId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ id: inboxMessage.id })
      .from(inboxMessage)
      .where(eq(inboxMessage.itemId, itemId));

    return row?.id ?? assert.fail("the item has no message");
  });

const thumbsUp = (
  agentId: string,
  messageId: string,
  rest: Partial<MessageReactionWrite> = {},
) => ({
  agentId,
  messageId,
  by: MANAGER_CHAT_AUTHOR.PERSON,
  kind: "thumbs-up",
  emoji: "👍",
  reacted: true,
  now: REACTED_AT,
  ...rest,
});

const reactorsOf = (messageId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ name: user.name })
        .from(managerChatReaction)
        .innerJoin(user, eq(user.id, managerChatReaction.reactorUserId))
        .where(eq(managerChatReaction.inboxMessageId, messageId))
        .orderBy(user.name),
    ),
    (rows) => rows.map((row) => row.name),
  );

it.layer(getTestDB())("reactions on a message by its own id", (it) => {
  it.effect("are given on a coding agent's Inbox message by the workspace, never an outsider", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const outsider = yield* openAccount;
      yield* named(owner, "Ada");
      yield* named(teammate, "Grace");
      const workspaceId = yield* openWorkspace(owner);
      yield* joinWorkspace(workspaceId, teammate);
      const agentId = yield* openAgentOnOwnTask(owner, workspaceId);

      const messageId = yield* messageOf(
        yield* openInboxItem(owner, workspaceId, null, agentId, true),
      );

      const manager = yield* openManagerAgent(owner, workspaceId);
      const given = yield* reactMessage(owner, thumbsUp(agentId, messageId));
      yield* reactMessage(teammate, thumbsUp(agentId, messageId));
      const refused = yield* reactMessage(outsider, thumbsUp(agentId, messageId));
      const misrouted = yield* reactMessage(owner, thumbsUp(manager.id, messageId));

      assert.deepEqual(given, { status: MANAGER_CHAT_REACTION_OUTCOME.DONE, changed: true });
      assert.deepEqual(refused, { status: MANAGER_CHAT_REACTION_OUTCOME.NO_MESSAGE });
      assert.deepEqual(misrouted, { status: MANAGER_CHAT_REACTION_OUTCOME.NO_MESSAGE });
      assert.deepEqual(yield* reactorsOf(messageId), ["Ada", "Grace"]);
    }),
  );

  it.effect("on an agent's messages are read back by its workspace alone, never an outsider", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const outsider = yield* openAccount;
      yield* openWorkspace(outsider);
      yield* named(owner, "Ada");
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));

      yield* writeManagerChatMessage(yield* memberDb(owner), {
        agentId: manager.id,
        id: "d4d4d4d4",
        clientKey: randomUUID(),
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorUserId: null,
        authorName: "Manager",
        text: "Shipped",
        attachments: [],
        inReplyTo: null,
        broadcast: false,
        turnId: null,
        lineId: null,
        now: SAID_AT,
      });
      yield* reactManagerChat(owner, thumbsUp(manager.id, "d4d4d4d4"));

      const readBy = (reader: string) =>
        Effect.gen(function* () {
          const db = yield* memberDb(reader);

          const since = yield* readMemberReactionsSince(db, {
            agentId: manager.id,
            since: SAID_AT,
            wordsChars: 4,
            limit: 5,
          });

          const onEntry = yield* readTranscriptReactions(db, {
            agentId: manager.id,
            entryIds: ["d4d4d4d4"],
          });

          return [
            since.map(({ words, reactorName }) => [words, reactorName]),
            onEntry.map(({ reactorName }) => reactorName),
          ];
        });

      assert.deepEqual(yield* readBy(owner), [[["Ship", "Ada"]], ["Ada"]]);
      assert.deepEqual(yield* readBy(outsider), [[], []]);
    }),
  );

  it.effect(
    "given by an Inbox reply's id are kept in the Manager's chat it joins, taken back there, and read by no outsider",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openAccount;
        const outsider = yield* openAccount;
        yield* named(owner, "Ada");
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const itemId = yield* openInboxItem(owner, workspaceId, null, manager.id, true);

        const [reply] = yield* db
          .insert(inboxMessage)
          .values({
            itemId,
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            userId: owner,
            text: "Ship it",
            clientKey: randomUUID(),
            createdAt: SAID_AT,
          })
          .returning({ id: inboxMessage.id });

        const messageId = reply?.id ?? assert.fail("the reply was not written");
        yield* reactMessage(owner, thumbsUp(manager.id, messageId));
        yield* pinMessage(owner, {
          agentId: manager.id,
          messageId,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: REACTED_AT,
        });

        const written = yield* writeManagerChatMessage(yield* memberDb(owner), {
          agentId: manager.id,
          id: "c3c3c3c3",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: owner,
          authorName: "Ada",
          text: "Ship it",
          attachments: [],
          inReplyTo: null,
          inboxMessageId: messageId,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: SAID_AT,
        });

        assert.equal(written.status, MANAGER_CHAT_OUTCOME.DONE);

        const kept = yield* readManagerChatReactions(owner, manager.id, ["c3c3c3c3"]);

        assert.deepEqual(
          (kept.get("c3c3c3c3") ?? []).map((given) => given.reactorName),
          ["Ada"],
        );
        assert.equal((yield* readManagerChatReactions(outsider, manager.id, ["c3c3c3c3"])).size, 0);
        assert.deepEqual(
          (yield* messagePinsOf(manager.id)).map((given) => given.chatId),
          ["c3c3c3c3"],
        );

        const taken = yield* reactManagerChat(owner, {
          ...thumbsUp(manager.id, "c3c3c3c3"),
          reacted: false,
        });

        assert.deepEqual(taken, { status: MANAGER_CHAT_REACTION_OUTCOME.DONE, changed: true });
        assert.deepEqual(yield* reactorsOf(messageId), []);
      }),
  );
});
