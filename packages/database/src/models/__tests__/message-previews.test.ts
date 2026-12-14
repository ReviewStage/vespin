import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { getTestDB, openAccount, openManagerAgent, openWorkspace } from "../../testing/index.js";
import { writeManagerChatMessage } from "../manager-chat-messages.js";
import { readLinkedMessage } from "../message-previews.js";

const SENT = new Date("2026-12-10T12:00:00Z");

it.layer(getTestDB())("a linked message", (it) => {
  it.effect("reads to a member who reaches its chat, and to no one else", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      yield* writeManagerChatMessage(owner, {
        agentId: manager.id,
        id: "a1b2c3d4",
        clientKey: randomUUID(),
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: owner,
        authorName: "Dana",
        text: "Can you make me an admin?",
        attachments: [],
        inReplyTo: null,
        broadcast: false,
        turnId: null,
        lineId: null,
        now: SENT,
      });
      const read = { agentId: manager.id, messageId: "a1b2c3d4", rowId: null };

      assert.deepEqual(
        {
          owner: yield* readLinkedMessage(owner, read),
          stranger: yield* readLinkedMessage(stranger, read),
        },
        {
          owner: Option.some({
            author: "member",
            userId: owner,
            authorName: "Dana",
            authorPicture: null,
            text: "Can you make me an admin?",
            createdAt: SENT,
            threadTitle: null,
            itemId: null,
            chatId: "a1b2c3d4",
          }),
          stranger: Option.none(),
        },
      );
    }),
  );

  it.effect("carries a Slack author's own name and picture, never the member who relayed it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      yield* writeManagerChatMessage(owner, {
        agentId: manager.id,
        id: "e5f6a7b8",
        clientKey: randomUUID(),
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: owner,
        authorName: "Dana",
        text: "Who is coming to dinner?",
        attachments: [],
        inReplyTo: null,
        broadcast: false,
        turnId: null,
        lineId: null,
        now: SENT,
      });
      yield* Database.use((db) =>
        db
          .update(inboxMessage)
          .set({
            slackAuthor: { name: "Hunter", picture: "https://avatars.slack-edge.com/hunter.png" },
          })
          .where(eq(inboxMessage.chatId, "e5f6a7b8")),
      );

      const read = yield* readLinkedMessage(owner, {
        agentId: manager.id,
        messageId: "e5f6a7b8",
        rowId: null,
      });

      assert.deepEqual(
        Option.map(read, ({ userId, authorName, authorPicture }) => ({
          userId,
          authorName,
          authorPicture,
        })),
        Option.some({
          userId: null,
          authorName: "Hunter",
          authorPicture: "https://avatars.slack-edge.com/hunter.png",
        }),
      );
    }),
  );
});
