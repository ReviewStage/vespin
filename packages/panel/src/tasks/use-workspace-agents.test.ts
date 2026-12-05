import {
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_STATUS,
  type ListedAgent,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { expect, it } from "vitest";
import { AGENTS_LISTED } from "../use-app-state.js";
import { workspaceAgentsNow } from "./use-workspace-agents.js";

const WORKSPACE_ID = "workspace-1";

function listed(id: string, createdAt: number, rest: Partial<ListedAgent> = {}): ListedAgent {
  return {
    id,
    taskId: null,
    model: "claude-opus-5-5",
    effort: "high",
    title: id,
    createdAt,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: WORKSPACE_ID,
    repository: null,
    ...rest,
  };
}

it("offers the oldest Chief of Staff beside a workspace with more agents than the cap", () => {
  const chief = listed("chief", 1, {
    kind: AGENT_KIND.MANAGER,
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  });

  const busy = Array.from({ length: AGENT_BOUNDS.MAX_WORKSPACE_AGENTS + 10 }, (_, at) =>
    listed(`agent-${at}`, at + 2),
  );

  const collections = { agents: { toArray: [chief, ...busy] } };

  const answer = workspaceAgentsNow(collections, AGENTS_LISTED.CARRIED, WORKSPACE_ID, null);

  expect(
    answer !== undefined && "agents" in answer ? answer.agents.map((a) => a.id) : [],
  ).toContain("chief");
});
