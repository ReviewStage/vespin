import assert from "node:assert/strict";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { test } from "vitest";
import type { OfferedModel } from "../../providers/model-catalog.js";
import { costOfTurns, usageOfTotals } from "./usage.js";

const PRICED: readonly OfferedModel[] = [
  {
    id: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: "anthropic",
    efforts: ["high"],
    pricing: { inputUsd: 0.000004, outputUsd: 0.00002 },
  },
  {
    id: "anthropic/claude-opus-5.5-fast",
    name: "Claude Opus 5.5 Fast",
    provider: "anthropic",
    efforts: ["high"],
    pricing: { inputUsd: 0.000008, outputUsd: 0.00004 },
  },
];

test("a fast turn is priced at Fast's rate, and one Anthropic refused Fast at the base model's standard rate", () => {
  const usage = {
    inputTokens: 1_000_000,
    outputTokens: 100_000,
    cachedInputTokens: 0,
    reasoningTokens: 0,
  };

  const turn = { model: "anthropic/claude-opus-5.5-fast", usage };

  assert.equal(costOfTurns([{ ...turn, fastRefused: false }], PRICED), 12);
  assert.equal(costOfTurns([{ ...turn, fastRefused: true }], PRICED), 6);
});

const TOKENS = { inputTokens: 1_000_000, outputTokens: 0, cachedInputTokens: 0 };

const OPUS_ON_PLAN = {
  ...TOKENS,
  cacheWriteTokens: 0,
  model: "anthropic/claude-opus-5.5",
  payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
};

const OPUS_ON_KEY = { ...OPUS_ON_PLAN, payer: AGENT_PAYER.API_KEY };

const UNPRICED_ON_KEY = { ...OPUS_ON_KEY, model: "openai/gone" };

test("usage prices each payer's share of a model on its own", () => {
  assert.deepEqual(
    usageOfTotals({ whole: { ...TOKENS, turns: 2 }, shares: [OPUS_ON_PLAN, OPUS_ON_KEY] }, PRICED),
    {
      ...TOKENS,
      costUsd: 8,
      shares: [
        { ...OPUS_ON_PLAN, costUsd: 4 },
        { ...OPUS_ON_KEY, costUsd: 4 },
      ],
    },
  );
});

test("an unpriced model leaves the known cost standing, marked partial, and no cost where nothing is priced", () => {
  const whole = { ...TOKENS, turns: 2 };

  assert.deepEqual(usageOfTotals({ whole, shares: [OPUS_ON_KEY, UNPRICED_ON_KEY] }, PRICED), {
    ...TOKENS,
    costUsd: 4,
    costPartial: true,
    shares: [{ ...OPUS_ON_KEY, costUsd: 4 }, UNPRICED_ON_KEY],
  });

  assert.deepEqual(usageOfTotals({ whole, shares: [UNPRICED_ON_KEY] }, PRICED), {
    ...TOKENS,
    costPartial: true,
    shares: [UNPRICED_ON_KEY],
  });
});

test("a billed row whose model has no price still has no cost", () => {
  const usage = { ...TOKENS, reasoningTokens: 0 };

  assert.equal(
    costOfTurns(
      [
        { model: OPUS_ON_KEY.model, fastRefused: false, usage },
        { model: UNPRICED_ON_KEY.model, fastRefused: false, usage },
      ],
      PRICED,
    ),
    undefined,
  );
});
