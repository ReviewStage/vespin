import assert from "node:assert/strict";
import { FROM_MESSAGE_HOW } from "@repo/features/agent-wire";
import { test } from "vitest";
import { MADE_KIND, messagesMade } from "./message-made-model.js";

const MANAGER = "manager";
const OTHER_MANAGER = "other-manager";

function from(agentId: string, chatId: string) {
  return { agentId, chatId, how: FROM_MESSAGE_HOW.NAMED };
}

test("a message shows what it made, an agent on its own task folding into the task", () => {
  const made = messagesMade({
    managerId: MANAGER,
    tasks: [
      { id: "task-ship", createdAt: 1, fromMessage: from(MANAGER, "ask") },
      { id: "task-other", createdAt: 2, fromMessage: from(OTHER_MANAGER, "ask") },
    ],
    agents: [
      { id: "agent-ship", taskId: "task-ship", createdAt: 3, fromMessage: from(MANAGER, "ask") },
      { id: "agent-helper", taskId: "task-ship", createdAt: 4 },
      { id: "agent-solo", taskId: null, createdAt: 6, fromMessage: from(MANAGER, "later") },
      { id: "manager-docs", taskId: null, createdAt: 5, fromMessage: from(MANAGER, "later") },
      { id: "agent-moved", taskId: "task-ship", createdAt: 7, fromMessage: from(MANAGER, "later") },
    ],
    pullRequests: [
      { url: "https://github.com/a/b/pull/1", agentId: "agent-helper", taskId: "task-ship" },
      { url: "https://github.com/a/b/pull/1", agentId: "agent-helper", taskId: "task-ship" },
      { url: "https://github.com/a/b/pull/2", agentId: "agent-solo", taskId: "" },
      { url: "https://github.com/a/b/pull/3", agentId: "agent-x", taskId: "task-other" },
    ],
  });

  assert.deepEqual(
    made,
    new Map([
      [
        "ask",
        [
          { kind: MADE_KIND.TASK, taskId: "task-ship" },
          { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/1" },
        ],
      ],
      [
        "later",
        [
          { kind: MADE_KIND.AGENT, agentId: "manager-docs" },
          { kind: MADE_KIND.AGENT, agentId: "agent-solo" },
          { kind: MADE_KIND.AGENT, agentId: "agent-moved" },
          { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/2" },
        ],
      ],
    ]),
  );
});
