// agent-status.test.ts -- which agents offer Stop and steer a message into their turn.
import { describe, expect, it } from "vitest";
import { offersStop, turnUnderWay } from "./agent-status.js";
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
