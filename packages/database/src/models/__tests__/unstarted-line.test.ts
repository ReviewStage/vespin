import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { runnerLine } from "../../schemas/runner-line.js";
import { conversations, messages, turns } from "../../schemas/storage.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import { getTestDB, openAccount, openManagerAgent } from "../../testing/index.js";
import { unstartedLineFreed } from "../unstarted-line.js";

const CLIENT_ID = randomUUID();

const NOW = new Date("2026-12-08T12:00:00Z");

interface Greeted {
  readonly userId: string;
  readonly agentId: string;
  readonly conversationId: string;
}

const openManager = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agent = yield* openManagerAgent(userId);

  return { userId, agentId: agent.id, conversationId: agent.conversationId };
});

const failUnstarted = ({ userId, conversationId }: Greeted) =>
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

const writeLine = (greeted: Greeted, awaitsTurnId: string, fromMember = false) =>
  Database.use((db) =>
    db.insert(messages).values({
      userId: greeted.userId,
      conversationId: greeted.conversationId,
      seq: 1,
      clientId: CLIENT_ID,
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Introduce yourself" }],
      placedAt: NOW,
      awaitsTurnId,
      ...(fromMember
        ? { sender: MESSAGE_SENDER.MEMBER, senderUserId: greeted.userId }
        : { sender: MESSAGE_SENDER.AGENT, senderAgentId: greeted.agentId }),
    }),
  );

const queueForRunner = ({ userId, agentId }: Greeted) =>
  Database.use((db) =>
    db
      .insert(runnerLine)
      .values({ agentId, userId, launch: 1, text: "Introduce yourself", lineId: CLIENT_ID }),
  );

const lostGreeting = Effect.gen(function* () {
  const greeted = yield* openManager;
  const turnId = yield* failUnstarted(greeted);
  yield* writeLine(greeted, turnId);
  yield* queueForRunner(greeted);

  return greeted;
});

const freed = (greeted: Greeted, userId = greeted.userId) =>
  unstartedLineFreed({
    userId,
    conversationId: greeted.conversationId,
    agentId: greeted.agentId,
    clientId: CLIENT_ID,
  });

const stateOf = ({ conversationId, agentId }: Greeted) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [line] = yield* db
      .select({ withdrawnAt: messages.withdrawnAt, awaitsTurnId: messages.awaitsTurnId })
      .from(messages)
      .where(eq(messages.conversationId, conversationId));

    const [conversation] = yield* db
      .select({ journal: conversations.journalRevision, rewound: conversations.rewoundRevision })
      .from(conversations)
      .where(eq(conversations.id, conversationId));

    const queued = yield* db
      .select({ id: runnerLine.id })
      .from(runnerLine)
      .where(eq(runnerLine.agentId, agentId));

    return {
      line: line ?? assert.fail("the line is gone"),
      conversation: conversation ?? assert.fail("the conversation is gone"),
      queued: queued.length,
    };
  });

it.layer(getTestDB())("a Manager's line whose turn never started", (it) => {
  it.effect(
    "is withdrawn once its turn failed before starting, rewinding open transcripts and its runner's copy",
    () =>
      Effect.gen(function* () {
        const greeted = yield* lostGreeting;
        const before = yield* stateOf(greeted);

        assert.equal(yield* freed(greeted), true);
        const after = yield* stateOf(greeted);
        assert.notEqual(after.line.withdrawnAt, null);
        assert.equal(after.line.awaitsTurnId, null);
        assert.equal(after.conversation.rewound, before.conversation.journal + 1);
        assert.equal(after.queued, 0);
      }),
  );

  it.effect("stands while the turn it awaits is still being written", () =>
    Effect.gen(function* () {
      const greeted = yield* openManager;
      yield* writeLine(greeted, randomUUID());

      assert.equal(yield* freed(greeted), false);
      assert.equal((yield* stateOf(greeted)).line.withdrawnAt, null);
    }),
  );

  it.effect("leaves a member's own line under the same client id alone", () =>
    Effect.gen(function* () {
      const greeted = yield* openManager;
      const turnId = yield* failUnstarted(greeted);
      yield* writeLine(greeted, turnId, true);

      yield* freed(greeted);
      assert.equal((yield* stateOf(greeted)).line.withdrawnAt, null);
    }),
  );

  it.effect("is never freed through another member's account", () =>
    Effect.gen(function* () {
      const greeted = yield* lostGreeting;
      const stranger = yield* openAccount;

      assert.equal(yield* freed(greeted, stranger), false);
      const state = yield* stateOf(greeted);
      assert.equal(state.line.withdrawnAt, null);
      assert.equal(state.queued, 1);
    }),
  );
});
