import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_MACHINE, AGENT_STATUS } from "./agent-wire.js";
import { GITHUB_ACCESS } from "./github-repositories-wire.js";
import { type AgentQueueReach, controlsQueue, taskAgentsWorking } from "./task-agents-model.js";

const STARTER = "starter";
const TEAMMATE = "teammate";

test.each<[string, AgentQueueReach, string, boolean]>([
  [
    "its starter may, on their own Mac",
    { starterId: STARTER, machine: AGENT_MACHINE.DEVICE },
    STARTER,
    true,
  ],
  [
    "a teammate may, on a cloud agent",
    { starterId: STARTER, machine: AGENT_MACHINE.VERCEL },
    TEAMMATE,
    true,
  ],
  [
    "a teammate may not, on the starter's Mac",
    { starterId: STARTER, machine: AGENT_MACHINE.DEVICE },
    TEAMMATE,
    false,
  ],
  [
    "a teammate may not, on the starter's own GitHub token",
    { starterId: STARTER, githubAccess: GITHUB_ACCESS.TOKEN },
    TEAMMATE,
    false,
  ],
])("who changes an agent's queue: %s", (_, agent, readerId, controls) => {
  assert.equal(controlsQueue(agent, readerId), controls);
});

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
    archivedAt: undefined,
  });

  const listed = [
    agent("a", "task-1", AGENT_STATUS.RUNNING),
    agent("b", "task-1", AGENT_STATUS.COMPLETED),
    agent("c", "task-2", AGENT_STATUS.RUNNING),
  ];

  assert.equal(taskAgentsWorking(listed, task), 1);
  assert.equal(taskAgentsWorking(undefined, task), 3);
});
