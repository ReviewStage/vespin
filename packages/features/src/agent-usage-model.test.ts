import { describe, expect, it } from "vitest";
import { agentCost } from "./agent-usage-model.js";
import { AGENT_PAYER, type AgentPayer, type AgentUsage } from "./agent-wire.js";
import { MODEL_PROVIDER } from "./models-wire.js";

const OPUS = "anthropic/claude-opus-5.6";
const SOL = "openai/gpt-6.1-sol";

const share = (model: string, payer: AgentPayer | undefined, costUsd: number | undefined) => ({
  model,
  inputTokens: 1_490_000,
  outputTokens: 10_000,
  cachedInputTokens: 900_000,
  ...(payer === undefined ? undefined : { payer }),
  ...(costUsd === undefined ? undefined : { costUsd }),
});

const usageOf = (
  cost: Pick<AgentUsage, "costUsd" | "costPartial">,
  ...shares: NonNullable<AgentUsage["shares"]>
): AgentUsage => ({ inputTokens: 1, outputTokens: 1, ...cost, shares });

describe("agentCost", () => {
  it("prices each model by who paid for it, dearest first, and names no payer an older turn left out", () => {
    const usage = usageOf(
      { costUsd: 7 },
      share(OPUS, undefined, 0.5),
      share(OPUS, AGENT_PAYER.CLAUDE_SUBSCRIPTION, 1),
      share(SOL, AGENT_PAYER.API_KEY, 3),
      share(OPUS, AGENT_PAYER.CLAUDE_SUBSCRIPTION, 2.5),
    );

    expect(agentCost(usage)).toMatchObject({
      total: "$7.00",
      models: [
        {
          model: "Opus 5.6",
          provider: MODEL_PROVIDER.ANTHROPIC,
          payer: "Claude plan",
          onApiKey: false,
          tokens: "3M tokens",
          cost: "$3.50",
        },
        {
          model: "GPT 6.1 Sol",
          provider: MODEL_PROVIDER.OPENAI,
          payer: "OpenAI API key",
          onApiKey: true,
          tokens: "1.5M tokens",
          cost: "$3.00",
        },
        { model: "Opus 5.6", payer: undefined, onApiKey: false, cost: "$0.50" },
      ],
    });
  });

  it("says a lone model's price once, in the total", () => {
    const usage = usageOf({ costUsd: 4 }, share(OPUS, AGENT_PAYER.CLAUDE_SUBSCRIPTION, 4));

    expect(agentCost(usage)).toMatchObject({
      total: "$4.00",
      models: [{ model: "Opus 5.6", tokens: "1.5M tokens", cost: undefined }],
    });
  });

  it("totals the models that have a price, and dashes one that has none", () => {
    const unpriced = share("openai/unlisted", AGENT_PAYER.API_KEY, undefined);

    const partial = usageOf(
      { costUsd: 4, costPartial: true },
      share(OPUS, AGENT_PAYER.API_KEY, 4),
      unpriced,
    );

    expect(agentCost(partial)).toMatchObject({
      total: "At least $4.00",
      models: [{ cost: "$4.00" }, { cost: "—" }],
    });
    expect(agentCost(usageOf({ costPartial: true }, unpriced))?.total).toBe("—");
  });

  it("shows no cost before anything is spent", () => {
    expect(agentCost(undefined)).toBeUndefined();
    expect(agentCost(usageOf({ costUsd: 0 }))).toBeUndefined();
  });
});
