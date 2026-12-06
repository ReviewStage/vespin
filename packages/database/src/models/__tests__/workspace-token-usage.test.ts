import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { conversations, type StoredTurnUsage, turns } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB, openAgentConversation, openWorkspace } from "../../testing/index.js";
import { workspaceTokenTotals } from "../workspace-token-usage.js";

const NOVEMBER = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") };

const OPUS = "anthropic/claude-opus-5.5";

const SONNET = "anthropic/claude-sonnet-5.5";

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

function counts(inputTokens: number, outputTokens: number) {
  return { inputTokens, outputTokens, cachedInputTokens: 0, reasoningTokens: 0 };
}

const settledTurn = (
  userId: string,
  conversationId: string,
  model: string | null,
  usage: StoredTurnUsage | null,
  settledAt: string,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const at = new Date(settledAt);

    yield* db.insert(turns).values({
      userId,
      conversationId,
      origin: TURN_ORIGIN.TYPED,
      status: TURN_STATUS.SETTLED,
      model,
      usage,
      queuedAt: at,
      startedAt: at,
      settledAt: at,
    });
  });

it.layer(getTestDB())("a workspace's month of tokens", (it) => {
  it.effect(
    "sums the workspace's agents' and workers' turns by starter and model, or one member's alone",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [ada, grace] = [yield* openAccount, yield* openAccount];
        const [acme, globex] = [yield* openWorkspace(ada), yield* openWorkspace(ada)];
        const adas = yield* openAgentConversation(ada, acme);
        const graces = yield* openAgentConversation(grace, acme);
        const elsewhere = yield* openAgentConversation(ada, globex);
        const worker = randomUUID();

        yield* db.insert(conversations).values({
          id: worker,
          userId: ada,
          kind: CONVERSATION_KIND.AGENT,
          parentConversationId: adas,
        });

        yield* settledTurn(ada, adas, OPUS, counts(1_000, 200), "2026-11-10T00:00:00Z");
        yield* settledTurn(
          ada,
          adas,
          SONNET,
          {
            ...counts(500, 50),
            byModel: [
              { model: OPUS, ...counts(100, 10) },
              { model: SONNET, ...counts(400, 40) },
            ],
          },
          "2026-11-11T00:00:00Z",
        );
        yield* settledTurn(ada, worker, SONNET, counts(60, 6), "2026-11-12T00:00:00Z");
        yield* settledTurn(grace, graces, OPUS, counts(7, 1), "2026-11-12T00:00:00Z");
        yield* settledTurn(ada, adas, OPUS, counts(9_000, 900), "2026-10-31T23:59:59Z");
        yield* settledTurn(ada, adas, OPUS, null, "2026-11-13T00:00:00Z");
        yield* settledTurn(ada, elsewhere, OPUS, counts(80_000, 8_000), "2026-11-13T00:00:00Z");

        const totals = yield* workspaceTokenTotals(acme, NOVEMBER.from, NOVEMBER.to, null);

        const byMember = new Map<string, Map<string | null, readonly number[]>>();

        for (const row of totals) {
          const models = byMember.get(row.userId) ?? new Map<string | null, readonly number[]>();
          const [turnsHeld = 0, input = 0, output = 0] = models.get(row.model) ?? [];
          models.set(row.model, [
            turnsHeld + row.turns,
            input + row.inputTokens,
            output + row.outputTokens,
          ]);
          byMember.set(row.userId, models);
        }

        assert.deepEqual(
          byMember,
          new Map([
            [
              ada,
              new Map([
                [OPUS, [2, 1_100, 210]],
                [SONNET, [2, 460, 46]],
              ]),
            ],
            [grace, new Map([[OPUS, [1, 7, 1]]])],
          ]),
        );

        const adasDays = new Map<string, number>();

        for (const row of totals.filter((each) => each.userId === ada)) {
          adasDays.set(row.day, (adasDays.get(row.day) ?? 0) + row.inputTokens);
        }

        assert.deepEqual(
          adasDays,
          new Map([
            ["2026-11-10", 1_000],
            ["2026-11-11", 500],
            ["2026-11-12", 60],
          ]),
        );
        assert.equal(
          new Set(totals.filter((each) => each.userId === ada).map((each) => each.agentId)).size,
          1,
        );

        assert.deepEqual(
          (yield* workspaceTokenTotals(acme, NOVEMBER.from, NOVEMBER.to, grace)).map((row) => [
            row.userId,
            row.inputTokens,
          ]),
          [[grace, 7]],
        );
      }),
  );
});
