import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_STATUS } from "./agent-wire.js";
import { taskAgentsWorking } from "./task-agents-model.js";

test("Done counts the task's agents at work off the agents held, and off its row's count before they are read", () => {
  const task = { id: "task-1", agents: { working: 3 } };

  const agent = (
    id: string,
    taskId: string,
    status: (typeof AGENT_STATUS)[keyof typeof AGENT_STATUS],
  ) => ({
    id,
    taskId,
    status,
    createdAt: 1,
  });

  const listed = [
    agent("a", "task-1", AGENT_STATUS.RUNNING),
    agent("b", "task-1", AGENT_STATUS.COMPLETED),
    agent("c", "task-2", AGENT_STATUS.RUNNING),
  ];

  assert.equal(taskAgentsWorking(listed, task), 1);
  assert.equal(taskAgentsWorking(undefined, task), 3);
});
