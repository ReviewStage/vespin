import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_PAYER, type AgentPayer } from "@repo/features/agent-wire";
import { TURN_ORIGIN, TURN_STATUS, type TurnStatus } from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import { Effect, Exit } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { conversationUsage } from "../../schemas/conversation-usage.js";
import { conversations, type StoredTurnUsage, turns } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB, openAgentConversation, openWorkspace } from "../../testing/index.js";
import { conversationUsageOf, forgetConversationUsage } from "../conversation-usage.js";
import { endTurn } from "../turn-state.js";

const OPUS = "anthropic/claude-opus-5.5";

const SONNET = "anthropic/claude-sonnet-5.5";

const AT = new Date("2026-12-08T00:00:00Z");

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

function counts(inputTokens: number, outputTokens: number, cachedInputTokens: number) {
  return { inputTokens, outputTokens, cachedInputTokens, reasoningTokens: 0 };
}

const turnOf = (
  userId: string,
  conversationId: string,
  status: TurnStatus,
  model: string | null,
  usage: StoredTurnUsage | null,
  fastRefused = false,
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .insert(turns)
      .values({
        userId,
        conversationId,
        origin: TURN_ORIGIN.TYPED,
        status,
        model,
        usage,
        fastRefused,
        queuedAt: AT,
        startedAt: AT,
        settledAt: status === TURN_STATUS.SETTLED ? AT : null,
      })
      .returning({ id: turns.id });

    assert.ok(row !== undefined);

    return row.id;
  });

const endedTurn = (
  userId: string,
  conversationId: string,
  model: string | null,
  usage: StoredTurnUsage,
  fastRefused = false,
) =>
  Effect.gen(function* () {
    const turnId = yield* turnOf(
      userId,
      conversationId,
      TURN_STATUS.RUNNING,
      model,
      null,
      fastRefused,
    );

    const ended = yield* endTurn(
      { userId, conversationId },
      {
        turnId,
        attempt: 0,
        lapsedAt: null,
        status: TURN_STATUS.SETTLED,
        settledAt: AT,
        failure: null,
        failureDetail: null,
        usage,
        responseIds: [],
        files: null,
      },
    );

    assert.ok(ended);

    return turnId;
  });

const keptOf = (userId: string, conversationId: string) =>
  Effect.map(conversationUsageOf(userId, conversationId), ({ whole, shares }) => ({
    whole,
    shares: [...shares].sort((a, b) => String(a.model).localeCompare(String(b.model))),
  }));

const paidFrom = (conversationId: string, payer: AgentPayer) =>
  Effect.flatMap(Database, (db) =>
    db.update(agentTable).set({ payer }).where(eq(agentTable.conversationId, conversationId)),
  );

const paidShares = (userId: string, conversationId: string) =>
  Effect.map(conversationUsageOf(userId, conversationId), ({ shares }) =>
    shares
      .map((share) => [share.model, share.payer, share.inputTokens] as const)
      .sort((a, b) => a[2] - b[2]),
  );

const spending = Effect.gen(function* () {
  const db = yield* Database;
  const [ada, grace] = [yield* openAccount, yield* openAccount];
  const adas = yield* openAgentConversation(ada, yield* openWorkspace(ada));
  const [worker, unended] = [randomUUID(), randomUUID()];

  yield* db.insert(conversations).values(
    [worker, unended].map((id) => ({
      id,
      userId: ada,
      kind: CONVERSATION_KIND.AGENT,
      parentConversationId: adas,
    })),
  );

  yield* turnOf(ada, unended, TURN_STATUS.SETTLED, SONNET, counts(10, 1, 0));

  yield* turnOf(ada, adas, TURN_STATUS.SETTLED, OPUS, counts(100, 10, 20));

  const first = yield* endedTurn(ada, adas, OPUS, {
    ...counts(1_000, 200, 300),
    cacheWriteTokens: 100,
  });

  yield* endedTurn(ada, worker, SONNET, {
    ...counts(900, 90, 500),
    byModel: [
      { model: OPUS, ...counts(500, 50, 0) },
      { model: SONNET, ...counts(400, 40, 500) },
    ],
  });

  yield* endedTurn(ada, adas, `${OPUS}-fast`, counts(50, 5.5, 0), true);

  return { ada, grace, adas, worker, first };
});

it.layer(getTestDB())("a conversation's kept usage", (it) => {
  it.effect("sums its own turns and its workers', kept or not yet kept, by priced model", () =>
    Effect.gen(function* () {
      const { ada, adas, worker } = yield* spending;

      assert.deepStrictEqual(yield* keptOf(ada, adas), {
        whole: { turns: 5, inputTokens: 2_060, outputTokens: 306.5, cachedInputTokens: 820 },
        shares: [
          {
            model: OPUS,
            payer: null,
            inputTokens: 1_650,
            outputTokens: 265.5,
            cachedInputTokens: 320,
            cacheWriteTokens: 100,
          },
          {
            model: SONNET,
            payer: null,
            inputTokens: 410,
            outputTokens: 41,
            cachedInputTokens: 400,
            cacheWriteTokens: 0,
          },
        ],
      });

      assert.deepStrictEqual((yield* keptOf(ada, worker)).whole, {
        turns: 1,
        inputTokens: 900,
        outputTokens: 90,
        cachedInputTokens: 500,
      });
    }),
  );

  it.effect("is read by no one but its own member", () =>
    Effect.gen(function* () {
      const { grace, adas } = yield* spending;

      assert.deepStrictEqual(yield* conversationUsageOf(grace, adas), {
        whole: { turns: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 },
        shares: [],
      });
    }),
  );

  it.effect("once forgotten after turns are cut, reads and refills from the turns left", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { ada, adas, first } = yield* spending;

      yield* db.delete(turns).where(eq(turns.id, first));
      yield* forgetConversationUsage(adas);

      assert.deepStrictEqual((yield* keptOf(ada, adas)).whole, {
        turns: 4,
        inputTokens: 1_060,
        outputTokens: 106.5,
        cachedInputTokens: 520,
      });

      yield* endedTurn(ada, adas, OPUS, counts(1, 1, 0));

      assert.deepStrictEqual((yield* keptOf(ada, adas)).whole, {
        turns: 5,
        inputTokens: 1_061,
        outputTokens: 107.5,
        cachedInputTokens: 520,
      });
    }),
  );

  it.effect("keeps one model's tokens apart by who paid, its workers' too, across switches", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const [ada, grace] = [yield* openAccount, yield* openAccount];
      const adas = yield* openAgentConversation(ada, yield* openWorkspace(ada));
      const worker = randomUUID();

      yield* db.insert(conversations).values({
        id: worker,
        userId: ada,
        kind: CONVERSATION_KIND.AGENT,
        parentConversationId: adas,
      });

      yield* paidFrom(adas, AGENT_PAYER.CLAUDE_SUBSCRIPTION);
      yield* endedTurn(ada, adas, OPUS, counts(100, 10, 0));
      yield* paidFrom(adas, AGENT_PAYER.API_KEY);
      yield* endedTurn(ada, adas, OPUS, counts(1_000, 10, 0));
      yield* endedTurn(ada, worker, OPUS, counts(2_000, 10, 0));
      yield* paidFrom(adas, AGENT_PAYER.CLAUDE_SUBSCRIPTION);
      yield* endedTurn(ada, adas, OPUS, counts(200, 10, 0));

      const split = [
        [OPUS, AGENT_PAYER.CLAUDE_SUBSCRIPTION, 300],
        [OPUS, AGENT_PAYER.API_KEY, 3_000],
      ];

      assert.deepStrictEqual(yield* paidShares(ada, adas), split);
      assert.deepStrictEqual(yield* paidShares(grace, adas), []);

      yield* forgetConversationUsage(adas);
      assert.deepStrictEqual(yield* paidShares(ada, adas), split);
    }),
  );

  it.effect("reads and refills from the turns where a deployment kept a total without shares", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const ada = yield* openAccount;
      const adas = yield* openAgentConversation(ada, yield* openWorkspace(ada));

      yield* paidFrom(adas, AGENT_PAYER.CLAUDE_SUBSCRIPTION);
      yield* endedTurn(ada, adas, OPUS, counts(100, 10, 0));

      yield* db
        .update(conversationUsage)
        .set({ inputTokens: 7, shares: null })
        .where(eq(conversationUsage.conversationId, adas));

      assert.deepStrictEqual(yield* paidShares(ada, adas), [
        [OPUS, AGENT_PAYER.CLAUDE_SUBSCRIPTION, 100],
      ]);

      yield* paidFrom(adas, AGENT_PAYER.API_KEY);
      yield* endedTurn(ada, adas, OPUS, counts(1_000, 10, 0));

      assert.deepStrictEqual(yield* paidShares(ada, adas), [
        [OPUS, AGENT_PAYER.CLAUDE_SUBSCRIPTION, 100],
        [OPUS, AGENT_PAYER.API_KEY, 1_000],
      ]);

      const [kept] = yield* db
        .select({
          turns: conversationUsage.turns,
          inputTokens: conversationUsage.inputTokens,
          shares: conversationUsage.shares,
        })
        .from(conversationUsage)
        .where(eq(conversationUsage.conversationId, adas));

      assert.deepStrictEqual([kept?.turns, kept?.inputTokens, kept?.shares?.length], [2, 1_100, 2]);
    }),
  );

  it.effect("adds every one of several turns ended at once, and keeps a turn with no model", () =>
    Effect.gen(function* () {
      const ada = yield* openAccount;
      const adas = yield* openAgentConversation(ada, yield* openWorkspace(ada));
      yield* endedTurn(ada, adas, null, counts(5, 1, 0));

      yield* Effect.all(
        [OPUS, SONNET, null, OPUS, SONNET, null].map((model) =>
          endedTurn(ada, adas, model, counts(100, 10, 0)),
        ),
        { concurrency: "unbounded" },
      );

      const { whole, shares } = yield* keptOf(ada, adas);

      assert.deepStrictEqual([whole.turns, whole.inputTokens], [7, 605]);

      assert.deepStrictEqual(
        shares.map((share) => [share.model, share.payer, share.inputTokens]),
        [
          [OPUS, null, 200],
          [SONNET, null, 200],
          [null, null, 205],
        ],
      );
    }),
  );

  it.effect("refuses stored shares that are not in their declared shape", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { ada, adas } = yield* spending;

      yield* db
        .update(conversationUsage)
        .set({ shares: sql`'[{"model": null, "payer": "nobody", "inputTokens": 1}]'::jsonb` })
        .where(eq(conversationUsage.conversationId, adas));

      assert.ok(Exit.isFailure(yield* Effect.exit(conversationUsageOf(ada, adas))));
    }),
  );
});
