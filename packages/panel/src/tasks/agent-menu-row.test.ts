import { AGENT_KIND, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { describe, expect, it } from "vitest";
import { agentMenuRow } from "./agent-menu-row.js";
import { mentionableAgent } from "./task-mentions.js";

const RELEASE_MANAGER: AgentSummary = {
  id: "3c1f6a2e-8b4d-4f7a-9e2c-5d6b7a8c9e0f",
  taskId: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
};

const PLACE = {
  models: undefined,
  me: undefined,
  directory: { members: undefined, readerId: undefined },
  taskId: "2b7e1d4c-6a3f-4e8b-9c1d-0f2e3a4b5c6d",
};

describe("agentMenuRow", () => {
  it("names no task under a Manager, which works on none", () => {
    const row = agentMenuRow(mentionableAgent(RELEASE_MANAGER, new Map(), undefined), PLACE);

    expect(row.detail).toBeUndefined();
  });

  it("keeps the names and activity on its hover card out of session replay", () => {
    const row = agentMenuRow(mentionableAgent(RELEASE_MANAGER, new Map(), undefined), PLACE);

    expect(row.card).toMatchObject({ type: ReplayPrivate });
  });
});
