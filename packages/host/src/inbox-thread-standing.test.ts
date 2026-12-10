import { TASKS_READ } from "@repo/features/tasks-view";
import { describe, expect, it } from "vitest";
import { INBOX_FEED } from "./app-state-reads.js";
import { threadStanding } from "./inbox-thread-standing.js";

const AGENT = "0b9e0c8e-5d0a-4a43-9a43-0d6a2f1f6f01";

const TASK = "7c1d2f0a-3b4e-4c5d-8e6f-9a0b1c2d3e4f";

const PUSHED_BEFORE_THE_FEED_CARRIES_IT = {
  feed: INBOX_FEED.ANSWERED,
  rowsRead: true,
  held: false,
  tasks: TASKS_READ.READY,
  inFeed: false,
} as const;

describe("a thread opened before the inbox carries it", () => {
  it.each([
    { holder: "its agent", taskId: null },
    { holder: "a task whose inbox was read", taskId: TASK },
  ])("waits while the service says it stands on $holder", ({ taskId }) => {
    const standing = threadStanding(PUSHED_BEFORE_THE_FEED_CARRIES_IT, {
      drawn: false,
      home: { agentId: AGENT, taskId, workspaceId: "workspace" },
      homeInbox: INBOX_FEED.ANSWERED,
    });

    expect(standing).toBe(INBOX_FEED.READING);
  });
});
