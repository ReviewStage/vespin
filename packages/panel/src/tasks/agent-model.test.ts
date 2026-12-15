import { AGENT_PAYER } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { describe, expect, it } from "vitest";
import { agentPayerParts } from "./agent-model.js";

describe("agentPayerParts", () => {
  it("shows a plan-paid agent's API-price estimate, and nothing where no price is known", () => {
    const words = (costUsd: number | undefined) =>
      agentPayerParts(AGENT_PAYER.CLAUDE_SUBSCRIPTION, MODEL_PROVIDER.ANTHROPIC, costUsd)?.words;

    expect(words(1234.5)).toMatch(/ · ~\$1,235 at API prices$/u);
    expect(words(undefined)).not.toMatch(/API prices/u);
    expect(agentPayerParts(AGENT_PAYER.API_KEY, MODEL_PROVIDER.ANTHROPIC, 4.12)?.words).toMatch(
      / · \$4\.12 so far$/u,
    );
  });
});
