import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { Effect, Option } from "effect";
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
            text: "Can you make me an admin?",
            createdAt: SENT,
            threadTitle: null,
            itemId: null,
            chatId: "a1b2c3d4",
            taskId: null,
            taskName: null,
            addresseeId: null,
            addresseeName: null,
          }),
          stranger: Option.none(),
        },
      );
    }),
  );
});
