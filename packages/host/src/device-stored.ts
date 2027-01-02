import type { StoredKind } from "@repo/sync";
import { INBOX_THREAD } from "./inbox-collections.js";
import { INBOX_MESSAGE } from "./inbox-messages.js";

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
} as const satisfies Record<string, StoredKind>;

export const CHAT_KEPT_READ = {
  MESSAGES: "messages",
  TURNS: "turns",
  TRANSCRIPT_HEADS: "transcriptHeads",
  MANAGER_THREADS: "managerThreads",
} as const;

const INBOX_KINDS: readonly StoredKind["name"][] = [
  INBOX_THREAD.stored,
  INBOX_MESSAGE.stored,
].flatMap((kind) => (kind === undefined ? [] : [kind.name]));

export const DEVICE_KEPT_KINDS: ReadonlySet<StoredKind["name"]> = new Set([
  ...Object.values(DEVICE_STORED).map((kind) => kind.name),
  ...INBOX_KINDS,
]);
