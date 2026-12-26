import assert from "node:assert/strict";
import { test } from "vitest";
import {
  AGENT_STATUS,
  type AgentStatus,
  PULL_REQUEST_STATE,
  type PullRequestState,
} from "./agent-wire.js";
import { otherRepositoryPullRequests, taskAgentsWorking } from "./task-agents-model.js";

test("Done counts the task's agents at work off the agents held, and off its row's count before they are read", () => {
  const task = { id: "task-1", agents: { working: 3 } };

  const agent = (id: string, taskId: string, status: AgentStatus) => ({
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

test("an agent's other repositories each answer one pull request, never the opened one's repository, whatever its case", () => {
  const at = (repository: string, number: number, state: PullRequestState) => ({
    url: `https://github.com/${repository}/pull/${number}`,
    state,
  });

  const web = at("acme/web", 3, PULL_REQUEST_STATE.OPEN);

  const listed = [
    at("acme/api", 1, PULL_REQUEST_STATE.OPEN),
    at("acme/web", 2, PULL_REQUEST_STATE.MERGED),
    web,
  ];

  assert.deepEqual(otherRepositoryPullRequests(listed, "Acme/API"), [
    { address: { repository: "acme/web", number: 3 }, pullRequest: web },
  ]);
  assert.deepEqual(otherRepositoryPullRequests([web], "acme/web"), []);
});
