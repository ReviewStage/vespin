import { AGENT_PAYER, AGENT_STATUS, type AgentTurn } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { TURN_STATUS } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { agentPayerParts, tabTurnOf, workingLineWords } from "./agent-model.js";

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

describe("workingLineWords", () => {
  const wordsOf = (turn: Partial<AgentTurn>, deviceName?: string) => {
    const standing = tabTurnOf(
      {
        status: AGENT_STATUS.RUNNING,
        turn: {
          id: "5d9f3b7c-2e4a-4f6b-8c8d-3e5f7a9b1c2d",
          queuedAt: 0,
          status: TURN_STATUS.QUEUED,
          ...turn,
        },
      },
      { turn: undefined, unanswered: false, rewinding: false },
    );

    return workingLineWords(standing.phase, standing.waitsUntil, standing.waitsOnCap, deviceName);
  };

  it("names the offline Mac a queued turn waits for, until it is handed over or stopped", () => {
    expect(wordsOf({ waitsOnDevice: true }, "Studio")).toBe("Waiting for Studio to come online");
    expect(wordsOf({ waitsOnDevice: true })).toBe("Waiting for Mac to come online");
    expect(wordsOf({ waitsOnDevice: true, waitsUntil: 60_000 }, "Studio")).toBe(
      "Waiting for Studio to come online",
    );
    expect(wordsOf({}, "Studio")).toBe("Starting…");
    expect(wordsOf({ waitsOnDevice: true, stopAsked: true }, "Studio")).toBe("Stopping…");
  });
});
