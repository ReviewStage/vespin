export const MESSAGE_THREAD_KIND = {
  TRANSCRIPT: "transcript",
  MANAGER_CHAT: "manager_chat",
  INBOX: "inbox",
  DESCRIPTION_COMMENT: "description_comment",
} as const;

export type MessageThreadKind = (typeof MESSAGE_THREAD_KIND)[keyof typeof MESSAGE_THREAD_KIND];
