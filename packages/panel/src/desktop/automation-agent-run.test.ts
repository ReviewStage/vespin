import assert from "node:assert/strict";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { test } from "vitest";
import { tasksControl } from "../testing/tasks-control.js";
import { openRunAgent } from "./automation-agent-run.js";

const DONE: TaskSummary = {
  id: "done",
  workspaceId: "workspace",
  name: "Done",
  createdAt: 1,
  updatedAt: 1,
  repository: null,
  status: TASK_STATUS.DONE,
};

const RUN: ListedAgent = {
  id: "run",
  taskId: DONE.id,
  model: "claude-opus-5-5",
  effort: "high",
  title: "Run",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  workspaceId: "workspace",
  repository: null,
  archivedAt: 2,
};

test("a run's agent not listed yet opens on its task once the list has loaded", () => {
  const following = taskListFollowing();
  following.write(1, { tasks: [DONE], taskAgents: [] }, false);
  const opened: (readonly string[])[] = [];

  const tasks = tasksControl({
    agentsCarried: true,
    onShowAgent: (taskId, agentId) => opened.push([taskId, agentId]),
  });

  openRunAgent(
    { ...tasks, agentView: { agentId: undefined, onOpen: (agentId) => opened.push([agentId]) } },
    following.collections,
    RUN.id,
  );

  assert.deepEqual(opened, []);

  following.write(2, { tasks: [DONE], taskAgents: [RUN] });

  assert.deepEqual(opened, [[DONE.id, RUN.id]]);
});
