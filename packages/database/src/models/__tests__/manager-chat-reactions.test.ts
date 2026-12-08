import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { MANAGER_CHAT_OUTCOME, writeManagerChatMessage } from "../manager-chat-messages.js";
import {
  MANAGER_CHAT_REACTION_OUTCOME,
  type MessageReactionWrite,
  reactManagerChat,
  reactMessage,
  readMessageReactions,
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

const thumbsUp = (messageId: string, rest: Partial<MessageReactionWrite> = {}) => ({
  messageId,
  by: MANAGER_CHAT_AUTHOR.PERSON,
  kind: "thumbs-up",
  emoji: "👍",
  reacted: true,
  now: REACTED_AT,
  ...rest,
});

const reactorsOf = (userId: string, messageId: string) =>
  Effect.map(readMessageReactions(userId, [messageId]), (read) =>
    (read.get(messageId) ?? []).map((given) => given.reactorName),
  );

it.layer(getTestDB())("reactions on a message by its own id", (it) => {
  it.effect(
    "are given and read on a coding agent's Inbox message by the workspace, never an outsider",
    () =>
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

        const given = yield* reactMessage(owner, thumbsUp(messageId));
        yield* reactMessage(teammate, thumbsUp(messageId));
        const refused = yield* reactMessage(outsider, thumbsUp(messageId));

        assert.deepEqual(given, { status: MANAGER_CHAT_REACTION_OUTCOME.DONE, changed: true });
        assert.deepEqual(refused, { status: MANAGER_CHAT_REACTION_OUTCOME.NO_MESSAGE });
        assert.deepEqual(yield* reactorsOf(teammate, messageId), ["Ada", "Grace"]);
        assert.deepEqual(yield* reactorsOf(outsider, messageId), []);
      }),
  );

  it.effect("read and take back a reaction given in a Manager's chat to the same message", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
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

      const written = yield* writeManagerChatMessage(owner, {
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

      yield* reactManagerChat(owner, { ...thumbsUp("c3c3c3c3"), agentId: manager.id });

      assert.deepEqual(yield* reactorsOf(owner, messageId), ["Ada"]);

      const taken = yield* reactMessage(owner, thumbsUp(messageId, { reacted: false }));

      assert.deepEqual(taken, { status: MANAGER_CHAT_REACTION_OUTCOME.DONE, changed: true });
      assert.deepEqual(yield* reactorsOf(owner, messageId), []);
    }),
  );
});
