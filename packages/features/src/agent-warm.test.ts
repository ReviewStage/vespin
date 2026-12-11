import { describe, expect, it } from "vitest";
import { agentWarmable } from "./agent-warm.js";
import { AGENT_MACHINE, AGENT_STATUS } from "./agent-wire.js";

describe("agentWarmable", () => {
  it("warms an agent on a member's Mac, so its paused VM wakes while the chat is open", () => {
    const agent = {
      machine: AGENT_MACHINE.DEVICE,
      mac: { name: "Studio" },
      status: AGENT_STATUS.COMPLETED,
    };

    expect(agentWarmable(agent)).toBe(true);
  });
});
