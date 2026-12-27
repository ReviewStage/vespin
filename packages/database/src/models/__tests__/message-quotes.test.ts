import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MESSAGE_PREVIEW_SOURCE } from "@repo/features/message-preview-wire";
import { Effect, Option } from "effect";
import { memberDb } from "../../core/scoped-db.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import { getTestDB, openAccount, openManagerAgent, openWorkspace } from "../../testing/index.js";
import { queueAgentMessage } from "../agent-queue-store.js";
import { deleteOwnManagerChatThread, writeManagerChatMessage } from "../manager-chat-messages.js";
import { deleteQueuedSendQuotes, keepMessageQuotes, readMessageQuote } from "../message-quotes.js";

const SENT = new Date("2026-12-10T12:00:00Z");

const PREVIEW = {
  authorKind: MANAGER_CHAT_AUTHOR.PERSON,
  authorName: "Dana",
  at: SENT.getTime(),
  sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
  sourceName: "Ops",
  text: "Can you make me an admin?",
} as const;

const chatLine = (userId: string, agentId: string, id: string) =>
  Effect.flatMap(memberDb(userId), (db) =>
    writeManagerChatMessage(db, {
      agentId,
      id,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Dana",
      text: "See this",
      attachments: [],
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: SENT,
    }),
  );

it.layer(getTestDB())("a message quote", (it) => {
  it.effect("reads to whoever reads its holder, to no one else, and goes with its holder", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      yield* chatLine(owner, manager.id, "a1b2c3d4");
      const holder = { agentId: manager.id, messageId: "a1b2c3d4" };
      const quote = { holder, linked: { agentId: randomUUID(), messageId: "e5f6a7b8" } };
      yield* keepMessageQuotes([{ ...quote, preview: PREVIEW }], SENT);

      const before = {
        owner: yield* readMessageQuote(owner, quote),
        stranger: yield* readMessageQuote(stranger, quote),
      };

      yield* deleteOwnManagerChatThread(yield* memberDb(owner), manager.id, "a1b2c3d4");
      yield* chatLine(owner, manager.id, "a1b2c3d4");

      assert.deepEqual(
        { ...before, afterDelete: yield* readMessageQuote(owner, quote) },
        { owner: Option.some(PREVIEW), stranger: Option.none(), afterDelete: Option.none() },
      );
    }),
  );

  it.effect("of a queued send goes when the queued send is taken back", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      const queuedId = randomUUID();
      const holder = { agentId: manager.id, messageId: "c9d0e1f2" };
      const quote = { holder, linked: { agentId: randomUUID(), messageId: "e5f6a7b8" } };

      yield* queueAgentMessage(owner, manager.id, {
        id: queuedId,
        text: "See this",
        line: {
          sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
          chat: { id: holder.messageId, threadRoot: null },
        },
      });
      yield* keepMessageQuotes([{ ...quote, preview: PREVIEW }], SENT);
      yield* deleteQueuedSendQuotes(manager.id, queuedId);
      yield* chatLine(owner, manager.id, holder.messageId);

      assert.deepEqual(yield* readMessageQuote(owner, quote), Option.none());
    }),
  );
});
