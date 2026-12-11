import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { SENT_PLACE } from "@repo/features/sent-wire";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { messages } from "../../schemas/storage.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentConversation,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { MANAGER_CHAT_OUTCOME, writeManagerChatMessage } from "../manager-chat-messages.js";
import { listSentMessages } from "../sent-messages.js";

const FIRST = new Date("2026-12-11T09:00:00Z");
const SECOND = new Date("2026-12-11T10:00:00Z");
const THIRD = new Date("2026-12-11T11:00:00Z");

const LISTED = 50;

const sayToManager = (userId: string, agentId: string, text: string, now: Date) =>
  Effect.gen(function* () {
    const written = yield* writeManagerChatMessage(userId, {
      agentId,
      id: randomUUID(),
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Ada",
      text,
      attachments: [],
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now,
    });

    assert.equal(written.status, MANAGER_CHAT_OUTCOME.DONE);
  });

const sayToAgent = (userId: string, conversationId: string, text: string, now: Date) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(messages).values({
      userId,
      conversationId,
      seq: 1,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: text === "" ? [] : [{ type: "text", text }],
      metadata: { channel: MESSAGE_CHANNEL.TYPED },
      createdAt: now,
      placedAt: now,
      finishedAt: now,
      sender: MESSAGE_SENDER.MEMBER,
      senderUserId: userId,
    });
  });

const wordsOf = (userId: string, workspaceId: string) =>
  Effect.map(listSentMessages(userId, workspaceId, LISTED), (sent) =>
    sent.map((each) => [each.place, each.text]),
  );

it.layer(getTestDB())("a member's sent messages", (it) => {
  it.effect(
    "list their own chat lines and agent messages in the workspace asked, newest first, and none of a teammate's",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const elsewhere = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);

        const manager = yield* openManagerAgent(owner, workspaceId);
        const away = yield* openManagerAgent(owner, elsewhere);
        const conversationId = yield* openAgentConversation(owner, workspaceId);

        yield* sayToManager(owner, manager.id, "Ship it", FIRST);
        yield* sayToManager(teammate, manager.id, "Me too", SECOND);
        yield* sayToManager(owner, away.id, "Somewhere else", SECOND);
        yield* sayToAgent(owner, conversationId, "Fix the flake", THIRD);

        assert.deepEqual(yield* wordsOf(owner, workspaceId), [
          [SENT_PLACE.TRANSCRIPT, "Fix the flake"],
          [SENT_PLACE.CHAT, "Ship it"],
        ]);
        assert.deepEqual(yield* wordsOf(teammate, workspaceId), [[SENT_PLACE.CHAT, "Me too"]]);
      }),
  );

  it.effect("list a message sent with no text, such as files alone", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const conversationId = yield* openAgentConversation(owner, workspaceId);

      yield* sayToAgent(owner, conversationId, "", FIRST);

      assert.deepEqual(yield* wordsOf(owner, workspaceId), [[SENT_PLACE.TRANSCRIPT, ""]]);
    }),
  );
});
