import { AGENT_PAYER } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { describe, expect, it } from "vitest";
import { agentPayerParts } from "./agent-model.js";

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
