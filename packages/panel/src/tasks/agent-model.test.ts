import { AGENT_PAYER, AGENT_STATUS, type AgentTurn } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { TURN_STATUS } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { agentPayerParts, liveTurnWords, tabTurnOf, WORKING_PHASE } from "./agent-model.js";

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

describe("tabTurnOf", () => {
  const standingOf = (turn: Partial<AgentTurn>) =>
    tabTurnOf(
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

  it("holds a queued turn for its offline Mac, drawing no working line, until it is handed over or stopped", () => {
    const held = { heldForDevice: true, drawsLine: false };
    const going = { heldForDevice: false, drawsLine: true };

    expect(standingOf({ waitsOnDevice: true })).toMatchObject(held);
    expect(standingOf({ waitsOnDevice: true, waitsUntil: 60_000 })).toMatchObject(held);
    expect(standingOf({})).toMatchObject(going);
    expect(standingOf({ waitsOnDevice: true, stopAsked: true })).toMatchObject(going);
  });

  it("holds a turn for its usage limit, drawing no working line, unless its Mac holds it or it is stopped", () => {
    const resetsAt = 60_000;

    expect(standingOf({ waitsUntil: resetsAt })).toMatchObject({
      usageHold: { resetsAt, onCap: false },
      drawsLine: false,
    });
    expect(standingOf({ waitsUntil: resetsAt, waitsOnCap: true }).usageHold).toEqual({
      resetsAt,
      onCap: true,
    });
    expect(standingOf({ waitsUntil: resetsAt, waitsOnDevice: true }).usageHold).toBeUndefined();
    expect(standingOf({ waitsUntil: resetsAt, stopAsked: true })).toMatchObject({
      usageHold: undefined,
      drawsLine: true,
    });
  });
});

describe("liveTurnWords", () => {
  const lines = [{}, { activity: "Reading the store" }, {}];

  it("says the running reply's label, with a later message under it, only while the turn works", () => {
    expect(liveTurnWords({ phase: WORKING_PHASE.WORKING }, lines)).toBe("Reading the store…");
    expect(liveTurnWords({ phase: WORKING_PHASE.WORKING }, [{}])).toBeUndefined();
    expect(liveTurnWords({ phase: WORKING_PHASE.STOPPING }, lines)).toBeUndefined();
  });
});
