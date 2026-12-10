import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import { describe, expect, it } from "vitest";
import { INBOX_FEED, inboxGroupsIn } from "./app-state-reads.js";
import { threadStanding } from "./inbox-thread-standing.js";

const MANAGER = "0b9e0c8e-5d0a-4a43-9a43-0d6a2f1f6f01";

const TASK = "7c1d2f0a-3b4e-4c5d-8e6f-9a0b1c2d3e4f";

const THREAD = "5e2a1b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b";

const PUSHED_BEFORE_THE_FEED_CARRIES_IT = {
  feed: INBOX_FEED.ANSWERED,
  rowsRead: true,
  held: false,
  tasks: TASKS_READ.READY,
  inFeed: false,
} as const;

function foundOn(taskId: string | null) {
  return {
    drawn: false,
    home: { agentId: MANAGER, taskId, workspaceId: "workspace" },
    homeInbox: INBOX_FEED.ANSWERED,
  };
}

const MANAGER_ROW: ListedAgent = {
  id: MANAGER,
  taskId: null,
  kind: AGENT_KIND.MANAGER,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: 1_000,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  workspaceId: "workspace",
  repository: null,
};

const MANAGER_THREAD: InboxItem = {
  id: THREAD,
  agentId: MANAGER,
  key: "release",
  revision: 1,
  version: 1,
  title: "Ship the release?",
  needsReply: true,
  status: INBOX_STATUS.OPEN,
  postedAt: 2_000,
  updatedAt: 2_000,
};

describe("a thread opened before the inbox carries it", () => {
  it.each([
    { holder: "its Manager", taskId: null },
    { holder: "a task whose inbox was read", taskId: TASK },
  ])("waits while the service says it stands on $holder", ({ taskId }) => {
    expect(threadStanding(PUSHED_BEFORE_THE_FEED_CARRIES_IT, foundOn(taskId), false)).toBe(
      INBOX_FEED.READING,
    );
  });

  it("stops waiting once the wait runs out, offering to read the inbox again", () => {
    expect(threadStanding(PUSHED_BEFORE_THE_FEED_CARRIES_IT, foundOn(null), true)).toBe(
      INBOX_FEED.FAILED,
    );
  });

  it("draws under its Manager once the inbox carries it", () => {
    const holdings = {
      read: new Map(),
      tasks: [],
      keptHolders: [],
      agents: { [MANAGER]: [MANAGER_THREAD] },
    };

    const drawn = inboxGroupsIn(holdings, [], undefined, [MANAGER_ROW]).map((group) => ({
      holder: "agent" in group.holder ? group.holder.agent.id : undefined,
      items: group.items.map((item) => item.id),
    }));

    expect(drawn).toEqual([{ holder: MANAGER, items: [THREAD] }]);
  });
});
