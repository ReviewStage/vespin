import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { conversations, messages, turns } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB, openAccount } from "../../testing/index.js";
import { unstartedLineFreed } from "../unstarted-line.js";

const CLIENT_ID = "intro-line";

const NOW = new Date("2026-12-08T12:00:00Z");

const openConversation = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const conversationId = randomUUID();
    yield* db
      .insert(conversations)
      .values({ id: conversationId, userId, kind: CONVERSATION_KIND.AGENT });

    return conversationId;
  });

const writeLine = (userId: string, conversationId: string, awaitsTurnId: string) =>
  Database.use((db) =>
    db.insert(messages).values({
      userId,
      conversationId,
      seq: 1,
      clientId: CLIENT_ID,
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Introduce yourself" }],
      placedAt: NOW,
      awaitsTurnId,
    }),
  );

const failUnstarted = (userId: string, conversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [turn] = yield* db
      .insert(turns)
      .values({
        userId,
        conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.FAILED,
        queuedAt: NOW,
        settledAt: NOW,
      })
      .returning({ id: turns.id });

    return turn?.id ?? assert.fail("the turn was not written");
  });

const lineOf = (conversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [line] = yield* db
      .select({ withdrawnAt: messages.withdrawnAt, awaitsTurnId: messages.awaitsTurnId })
      .from(messages)
      .where(eq(messages.conversationId, conversationId));

    return line ?? assert.fail("the line is gone");
  });

it.layer(getTestDB())("a line whose turn never started", (it) => {
  it.effect("is withdrawn once its turn failed before starting, so it may be sent again", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* openConversation(userId);
      const turnId = yield* failUnstarted(userId, conversationId);
      yield* writeLine(userId, conversationId, turnId);

      assert.equal(yield* unstartedLineFreed({ userId, conversationId }, CLIENT_ID), true);
      const line = yield* lineOf(conversationId);
      assert.notEqual(line.withdrawnAt, null);
      assert.equal(line.awaitsTurnId, null);
    }),
  );

  it.effect("stands while the turn it awaits is still being written", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* openConversation(userId);
      yield* writeLine(userId, conversationId, randomUUID());

      assert.equal(yield* unstartedLineFreed({ userId, conversationId }, CLIENT_ID), false);
      assert.equal((yield* lineOf(conversationId)).withdrawnAt, null);
    }),
  );

  it.effect("is never freed through another member's account", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      const conversationId = yield* openConversation(owner);
      const turnId = yield* failUnstarted(owner, conversationId);
      yield* writeLine(owner, conversationId, turnId);

      assert.equal(
        yield* unstartedLineFreed({ userId: stranger, conversationId }, CLIENT_ID),
        false,
      );
      assert.equal((yield* lineOf(conversationId)).withdrawnAt, null);
    }),
  );
});
