/** thread-read-vocabulary.ts -- the kinds of thread a member's read mark names (`schemas/thread-read.ts`). */

/**
 * What a read mark's thread is, and so what its id names: a Manager's chat
 * thread, by its root message's id, which is unique within its Manager's
 * chat alone. Room is left for an Inbox item's thread beside it.
 */
export const THREAD_KIND = {
  MANAGER_CHAT: "manager_chat",
} as const;

export type ThreadKind = (typeof THREAD_KIND)[keyof typeof THREAD_KIND];
