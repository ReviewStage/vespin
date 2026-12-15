import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { describe, expect, it } from "vitest";
import { type ManagerAgentAsk, managerAgentStart } from "./manager-agent-start.js";

const ASK: ManagerAgentAsk = {
  workspaceId: "workspace-1",
  managerAgentId: "manager-release",
  repository: "acme/web",
  agent: { prompt: "Write the weekly digest email", runsOn: { machine: AGENT_MACHINE.VERCEL } },
};

function keys(): () => string {
  let made = 0;

  return () => {
    made += 1;

    return `key-${made}`;
  };
}

describe("managerAgentStart", () => {
  it("starts under the Manager picked after a first try, with a key the first Manager's start never held", () => {
    const newKey = keys();
    const first = managerAgentStart(undefined, ASK, newKey);

    const switched = managerAgentStart(
      first.held,
      { ...ASK, managerAgentId: "manager-docs" },
      newKey,
    );

    expect(switched.request.managerAgentId).toBe("manager-docs");
    expect(switched.request.asManager).toBe(true);
    expect(switched.request.agent?.idempotencyKey).not.toBe(first.request.agent?.idempotencyKey);
  });

  it("sends the same key again when nothing the member chose changed, so a lost answer is retried", () => {
    const newKey = keys();
    const first = managerAgentStart(undefined, ASK, newKey);
    const again = managerAgentStart(first.held, ASK, newKey);

    expect(again.request.agent?.idempotencyKey).toBe(first.request.agent?.idempotencyKey);
  });
});
