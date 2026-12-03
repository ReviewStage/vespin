export const THREAD_KIND = {
  MANAGER_CHAT: "manager_chat",
} as const;

export type ThreadKind = (typeof THREAD_KIND)[keyof typeof THREAD_KIND];
