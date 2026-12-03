// agent-status.test.ts -- which agents offer Stop, steer a message into their turn, or send a queued one now.
import { describe, expect, it } from "vitest";
import { BOOT_PHASE } from "./agent-boot.js";
import { offersStop, queuedMayGoNow, turnUnderWay } from "./agent-status.js";
import { AGENT_STATUS } from "./agent-wire.js";

describe("offersStop and turnUnderWay", () => {
  it.each([
    { case: "a running turn", agent: { status: AGENT_STATUS.RUNNING }, expected: true },
    { case: "a booting agent", agent: { status: AGENT_STATUS.STARTING }, expected: false },
    {
      case: "an agent whose stop was asked",
      agent: { status: AGENT_STATUS.RUNNING, stoppable: false as const },
      expected: false,
    },
  ])("$case: $expected", ({ agent, expected }) => {
    expect({ stop: offersStop(agent), steers: turnUnderWay(agent) }).toEqual({
      stop: expected,
      steers: expected,
    });
  });
});

describe("queuedMayGoNow", () => {
  const idle = { status: AGENT_STATUS.COMPLETED, turnId: "turn", boot: null, read: true };

  it.each([
    { case: "an idle agent", agent: idle, expected: true },
    {
      case: "a booting agent",
      agent: { ...idle, status: AGENT_STATUS.STARTING, boot: BOOT_PHASE.STARTING },
      expected: false,
    },
    {
      case: "a starting agent with no turn and no page read",
      agent: { ...idle, status: AGENT_STATUS.STARTING, turnId: null, boot: undefined, read: false },
      expected: false,
    },
  ])("$case: $expected", ({ agent, expected }) => {
    expect(queuedMayGoNow(agent)).toBe(expected);
  });
});
