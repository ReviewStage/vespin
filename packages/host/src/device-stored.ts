import type { StoredKind } from "@repo/sync";

const INBOX_VERSION = 1;

export const DEVICE_STORED = {
  TASK_RECORD: { name: "taskRecord", version: 2 },
  MESSAGE: { name: "message", version: 4 },
  PAGE: { name: "page", version: 1 },
  COMMENT_THREAD: { name: "commentThread", version: 2 },
  REVISION: { name: "revision", version: 1 },
  PLAN: { name: "plan", version: 2, readsFrom: 1 },
  AGENT: { name: "agent", version: 5, readsFrom: 3 },
  TURN: { name: "turn", version: 1 },
  MANAGER_THREAD: { name: "managerThread", version: 5 },
  TRANSCRIPT_HEAD: { name: "transcriptHead", version: 2 },
  INBOX_THREAD: { name: "inboxThread", version: INBOX_VERSION },
  INBOX_MESSAGE: { name: "inboxMessage", version: INBOX_VERSION },
} as const satisfies Record<string, StoredKind>;

export const INBOX_KEPT_READ = "inbox";

export const CHAT_KEPT_READ = {
  MESSAGES: "messages",
  TURNS: "turns",
  TRANSCRIPT_HEADS: "transcriptHeads",
  MANAGER_THREADS: "managerThreads",
} as const;

export const TASK_KEPT_READ = {
  PLANS: "taskList.plans",
  AGENTS: "taskList.agents",
  COLD_PLANS: "coldTasks.plans",
  COLD_AGENTS: "coldTasks.agents",
  REVISIONS: "revisions",
} as const;

export const DEVICE_KEPT_KINDS: ReadonlySet<StoredKind["name"]> = new Set(
  Object.values(DEVICE_STORED).map((kind) => kind.name),
);
