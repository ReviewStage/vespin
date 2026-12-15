import { AGENT_PAYER } from "@repo/features/agent-wire";
import { expect, it } from "vitest";
import { planSavingsLines, SAVINGS_SCOPE } from "./plan-savings-model.js";

const RANGE = { from: "2026-11-16", to: "2026-12-15" } as const;

it("prices only a member's priced plan tokens, names only plans that priced, and draws no card with nothing priced", () => {
  const answer = {
    ...RANGE,
    plans: [
      {
        userId: "ada",
        payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
        tokens: 16_000_000_000,
        unpricedTokens: 0,
        listPriceMicroUsd: 7_000_000_000,
      },
      {
        userId: "ada",
        payer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
        tokens: 500_000_000,
        unpricedTokens: 2_000_000,
        listPriceMicroUsd: 700_000_000,
      },
      {
        userId: "ada",
        payer: AGENT_PAYER.GEMINI_SUBSCRIPTION,
        tokens: 3_000_000_000,
        unpricedTokens: 3_000_000_000,
        listPriceMicroUsd: null,
      },
      {
        userId: "maya",
        payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
        tokens: 1_000,
        unpricedTokens: 1_000,
        listPriceMicroUsd: null,
      },
    ],
  };

  const own = planSavingsLines(answer, "ada", { kind: SAVINGS_SCOPE.OWN });

  expect(own?.figure).toBe("$7,700");
  expect(own?.headline).toBe("at API prices for 16.5B tokens on your Claude and Codex plans");
  expect(own?.pictured).toBe("at API prices for 16.5B tokens on my Claude and Codex plans");
  expect(own?.unpriced).toMatch(/3B tokens/u);
  expect(own?.share).toMatch(/^My Vespin agents used 16\.5B tokens on my Claude and Codex plans/u);
  expect(planSavingsLines(answer, "maya", { kind: SAVINGS_SCOPE.OWN })).toBeUndefined();
});
