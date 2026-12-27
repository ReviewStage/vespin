import { describe, expect, it } from "vitest";
import { agentPayerParts, payerPlanOf, payerWords, planWordsOf } from "./agent-payer-model.js";
import { AGENT_PAYER, type AgentPayer } from "./agent-wire.js";
import { MODEL_PROVIDER } from "./models-wire.js";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_STATUS,
  type SubscriptionKeySummary,
} from "./provider-key-wire.js";

describe("agentPayerParts", () => {
  it("prices a plan-paid agent at API prices, and leaves an unpriced one unpriced", () => {
    const plan = (costUsd: number | undefined) =>
      agentPayerParts(AGENT_PAYER.CLAUDE_SUBSCRIPTION, MODEL_PROVIDER.ANTHROPIC, costUsd);

    expect(plan(1234.5)).toMatchObject({ words: "Claude plan", cost: "$1,235 at API prices" });
    expect(plan(undefined)).toMatchObject({ words: "Claude plan", cost: undefined });
    expect(agentPayerParts(AGENT_PAYER.API_KEY, MODEL_PROVIDER.ANTHROPIC, 4.12)?.cost).toBe(
      "$4.12 so far",
    );
  });
});

describe("payerWords", () => {
  it("says whose plan or key pays, and names no holder for the app's own key", () => {
    const words = (payer: AgentPayer, teammate?: string) => {
      const parts = agentPayerParts(payer, MODEL_PROVIDER.ANTHROPIC, undefined);

      return parts && payerWords(parts, teammate);
    };

    expect(words(AGENT_PAYER.CLAUDE_SUBSCRIPTION)).toBe("Your Claude plan");
    expect(words(AGENT_PAYER.CLAUDE_SUBSCRIPTION, "Charles Pan")).toBe("Charles Pan’s Claude plan");
    expect(words(AGENT_PAYER.APP, "Charles Pan")).toBe("Vespin's API key");
  });
});

describe("planWordsOf", () => {
  const claude = (id: string, addedAt: number, label?: string): SubscriptionKeySummary => ({
    provider: MODEL_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    hint: "…41d0",
    addedAt,
    statusAt: addedAt,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    id,
    position: 0,
    ...(label === undefined ? undefined : { label }),
  });

  it("tells one plan from another of its kind, by its label or else its place in Settings", () => {
    const first = claude("first", 1);
    const second = claude("second", 2);
    const max = claude("max", 3, "Claude Max");

    expect(planWordsOf(first, [first])).toBe("Claude plan");
    expect(planWordsOf(second, [second, first, max])).toBe("Claude plan 2");
    expect(planWordsOf(max, [first, second, max])).toBe("Claude plan (Claude Max)");
  });

  it("finds the plan that paid, and never reads one for a teammate's agent", () => {
    const max = claude("max", 1, "Claude Max");
    const paying = AGENT_PAYER.CLAUDE_SUBSCRIPTION;

    expect(payerPlanOf(paying, [max], "max", false)).toBe(max);
    expect(payerPlanOf(paying, [max], "max", false, true)).toBeUndefined();
  });
});
