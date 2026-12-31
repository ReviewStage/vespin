export const READ_STATE_TARGET = {
  AGENT: "agent",
  TASK: "task",
  COMMENT_THREAD: "comment_thread",
  INBOX_ITEM: "inbox_item",
  MANAGER_CHAT_THREAD: "manager_chat_thread",
} as const;

export type ReadStateTargetKind = (typeof READ_STATE_TARGET)[keyof typeof READ_STATE_TARGET];
