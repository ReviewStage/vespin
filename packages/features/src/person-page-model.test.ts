import { expect, it } from "vitest";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "./agent-wire.js";
import { personPage } from "./person-page-model.js";
import type { TaskSummary } from "./task-wire.js";

const WORKSPACE_ID = "workspace-1";

const MAKER = { userId: "user-ada", name: "Ada Lovelace" };

const ASKER = { userId: "user-grace", name: "Grace Hopper" };

const TASK: TaskSummary = {
  id: "task-widget",
  workspaceId: WORKSPACE_ID,
  name: "Fix the widget",
  createdAt: 1,
  updatedAt: 1,
  repository: null,
};

function running(title: string, rest: Partial<ListedAgent>): ListedAgent {
  return {
    id: `agent-${title}`,
    taskId: TASK.id,
    model: "claude-opus-5-5",
    effort: "high",
    title,
    createdAt: 1,
    status: AGENT_STATUS.RUNNING,
    turnId: null,
    workspaceId: WORKSPACE_ID,
    repository: null,
    startedBy: MAKER,
    ...rest,
  };
}

it("lists as working for a member the agent a teammate's Manager started on their ask, and the starter's own where the service names no one", () => {
  const asked = running("asked", { worksFor: [ASKER.userId] });
  const own = running("own", { worksFor: [MAKER.userId] });
  const unnamed = running("unnamed", {});
  const agents = [asked, own, unnamed];

  const working = (userId: string) =>
    personPage(userId, [TASK], agents, { id: WORKSPACE_ID, managers: [] }).working.map(
      ({ agent }) => agent.id,
    );

  expect(working(ASKER.userId)).toEqual([asked.id]);
  expect(working(MAKER.userId).toSorted()).toEqual([own.id, unnamed.id].toSorted());
});

it("lists among its owner's Managers the Manager made on a teammate's ask", () => {
  const manager = running("triage", {
    kind: AGENT_KIND.MANAGER,
    taskId: null,
    worksFor: [ASKER.userId],
  });

  const managers = (userId: string) =>
    personPage(userId, [TASK], [], { id: WORKSPACE_ID, managers: [manager] }).managers.map(
      ({ id }) => id,
    );

  expect([managers(MAKER.userId), managers(ASKER.userId)]).toEqual([[manager.id], []]);
});
