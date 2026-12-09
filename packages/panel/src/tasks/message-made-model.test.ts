import assert from "node:assert/strict";
import { FROM_MESSAGE_HOW } from "@repo/features/agent-wire";
import { test } from "vitest";
import { MADE_KIND, messagesMade } from "./message-made-model.js";

const MANAGER = "manager";
const OTHER_MANAGER = "other-manager";
const HOME = "workspace-home";
const MOVED = "workspace-moved";

function from(agentId: string, chatId: string) {
  return { agentId, chatId, how: FROM_MESSAGE_HOW.NAMED };
}

test("a message shows what it made, an agent on its own task folding into the task", () => {
  const made = messagesMade({
    managerId: MANAGER,
    tasks: [
      { id: "task-ship", workspaceId: HOME, createdAt: 1, fromMessage: from(MANAGER, "ask") },
      {
        id: "task-other",
        workspaceId: HOME,
        createdAt: 2,
        fromMessage: from(OTHER_MANAGER, "ask"),
      },
    ],
    agents: [
      {
        id: "agent-ship",
        workspaceId: HOME,
        taskId: "task-ship",
        createdAt: 3,
        fromMessage: from(MANAGER, "ask"),
      },
      { id: "agent-helper", workspaceId: HOME, taskId: "task-ship", createdAt: 4 },
      {
        id: "agent-solo",
        workspaceId: HOME,
        taskId: null,
        createdAt: 6,
        fromMessage: from(MANAGER, "later"),
      },
      {
        id: "manager-docs",
        workspaceId: HOME,
        taskId: null,
        createdAt: 5,
        fromMessage: from(MANAGER, "later"),
      },
      {
        id: "agent-moved",
        workspaceId: MOVED,
        taskId: "task-ship",
        createdAt: 7,
        fromMessage: from(MANAGER, "later"),
      },
    ],
    pullRequests: [
      { url: "https://github.com/a/b/pull/1", agentId: "agent-helper", taskId: "task-ship" },
      { url: "https://github.com/a/b/pull/1", agentId: "agent-helper", taskId: "task-ship" },
      { url: "https://github.com/a/b/pull/2", agentId: "agent-solo", taskId: null },
      { url: "https://github.com/a/b/pull/3", agentId: "agent-x", taskId: "task-other" },
      { url: "https://github.com/a/b/pull/4", agentId: "agent-moved", taskId: "task-ship" },
    ],
  });

  assert.deepEqual(
    made,
    new Map([
      [
        "ask",
        [
          { kind: MADE_KIND.TASK, taskId: "task-ship", workspaceId: HOME },
          { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/1" },
          { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/4" },
        ],
      ],
      [
        "later",
        [
          { kind: MADE_KIND.AGENT, agentId: "manager-docs", workspaceId: HOME },
          { kind: MADE_KIND.AGENT, agentId: "agent-solo", workspaceId: HOME },
          { kind: MADE_KIND.AGENT, agentId: "agent-moved", workspaceId: MOVED },
          { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/2" },
          { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/4" },
        ],
      ],
    ]),
  );
});

test("a message's workers and the tasks they make fold into the chip above them, each PR its own", () => {
  const made = messagesMade({
    managerId: MANAGER,
    tasks: [
      { id: "task-ship", workspaceId: HOME, createdAt: 1, fromMessage: from(MANAGER, "ask") },
      {
        id: "task-sub",
        workspaceId: HOME,
        createdAt: 4,
        fromMessage: from(MANAGER, "ask"),
        parentTaskId: "task-ship",
      },
      {
        id: "task-aside",
        workspaceId: HOME,
        createdAt: 5,
        fromMessage: from(MANAGER, "ask"),
        creatorAgentId: "agent-scout",
      },
    ],
    agents: [
      {
        id: "agent-ship",
        workspaceId: HOME,
        taskId: "task-ship",
        createdAt: 2,
        fromMessage: from(MANAGER, "ask"),
        startedByAgentId: MANAGER,
      },
      {
        id: "agent-tests",
        workspaceId: HOME,
        taskId: "task-ship",
        createdAt: 3,
        fromMessage: from(MANAGER, "ask"),
        startedByAgentId: "agent-ship",
      },
      {
        id: "agent-sub",
        workspaceId: HOME,
        taskId: "task-sub",
        createdAt: 6,
        fromMessage: from(MANAGER, "ask"),
        startedByAgentId: "agent-ship",
      },
      {
        id: "agent-scout",
        workspaceId: HOME,
        taskId: null,
        createdAt: 7,
        fromMessage: from(MANAGER, "look"),
      },
      {
        id: "agent-scout-helper",
        workspaceId: HOME,
        taskId: null,
        createdAt: 8,
        fromMessage: from(MANAGER, "look"),
        startedByAgentId: "agent-scout",
      },
    ],
    pullRequests: [
      { url: "https://github.com/a/b/pull/1", agentId: "agent-ship", taskId: "task-ship" },
      { url: "https://github.com/a/b/pull/2", agentId: "agent-sub", taskId: "task-sub" },
    ],
  });

  assert.deepEqual(
    made,
    new Map([
      [
        "ask",
        [
          {
            kind: MADE_KIND.TASK,
            taskId: "task-ship",
            workspaceId: HOME,
            folded: { workers: 2, tasks: 1 },
          },
          { kind: MADE_KIND.TASK, taskId: "task-aside", workspaceId: HOME },
          { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/1" },
          { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/2" },
        ],
      ],
      [
        "look",
        [
          {
            kind: MADE_KIND.AGENT,
            agentId: "agent-scout",
            workspaceId: HOME,
            folded: { workers: 1, tasks: 0 },
          },
        ],
      ],
    ]),
  );
});

test("an agent that makes a new parent for its own task folds under that parent, not out of sight", () => {
  const made = messagesMade({
    managerId: MANAGER,
    tasks: [
      {
        id: "task-ship",
        workspaceId: HOME,
        createdAt: 1,
        fromMessage: from(MANAGER, "ask"),
        parentTaskId: "task-epic",
      },
      {
        id: "task-epic",
        workspaceId: HOME,
        createdAt: 3,
        fromMessage: from(MANAGER, "ask"),
        creatorAgentId: "agent-ship",
      },
    ],
    agents: [
      {
        id: "agent-ship",
        workspaceId: HOME,
        taskId: "task-ship",
        createdAt: 2,
        fromMessage: from(MANAGER, "ask"),
      },
    ],
    pullRequests: [],
  });

  assert.deepEqual(
    made,
    new Map([
      [
        "ask",
        [
          {
            kind: MADE_KIND.TASK,
            taskId: "task-epic",
            workspaceId: HOME,
            folded: { workers: 0, tasks: 1 },
          },
        ],
      ],
    ]),
  );
});
