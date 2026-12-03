/**
 * manager-chat-thread-read.ts -- one thread of a Manager's chat as its own read holds it beside the chat (`MANAGER_CHAT_THREAD_READ`), as every client draws it: the message it stands on, its replies laid among the chat's messages, the replies not read yet as gaps, and where a reply the chat cannot place stands.
 */

import type { ManagerChatLiveMessage } from "./manager-chat-live.js";
import type { ManagerThreadView } from "./manager-threads-live.js";

/** A run of a thread's replies not read, newer than the message of seq `below` and older than `above`, the oldest held over it, which its next page is read before. */
export interface ThreadReadGap {
  readonly above: number;
  readonly below: number;
}

/** A thread's own read as a window holds it: its replies, newest first, the older pages read past them, any run not read between them a gap, and the message it stands on apart. */
export interface ThreadRead {
  readonly messages: readonly ManagerChatLiveMessage[];
  readonly root?: ManagerChatLiveMessage | undefined;
  readonly before?: number | undefined;
  readonly gaps?: readonly ThreadReadGap[] | undefined;
}

const NO_MESSAGES: readonly ManagerChatLiveMessage[] = [];

const NO_GAPS: readonly ThreadReadGap[] = [];

/** The message `messageId`'s thread stands on, where the reader's threads hold it among a thread's latest replies; none otherwise. */
export function threadRootOf(
  threads: readonly ManagerThreadView[] | undefined,
  agentId: string,
  messageId: string,
): string | undefined {
  return threads?.find(
    (each) => each.agentId === agentId && each.replies.some((reply) => reply.id === messageId),
  )?.rootId;
}

/** The message a thread's read stands on, as its replies name it, or its root where it holds no reply; none before it answers. */
export function rootOfThreadRead(thread: ThreadRead | undefined): string | undefined {
  if (thread === undefined) return undefined;

  return (
    thread.root?.id ??
    thread.messages.find((message) => message.threadRoot !== null)?.threadRoot ??
    undefined
  );
}

/** A thread's read as the chat's messages beside it: its replies and the message it stands on. */
export function threadMessagesOf(
  thread: ThreadRead | undefined,
): readonly ManagerChatLiveMessage[] | undefined {
  if (thread?.root === undefined) return thread?.messages;

  return [...thread.messages, thread.root];
}

/**
 * The chat's messages with a thread's read beside them (`thread`), newest
 * first, as the chat's view reads them: each of the thread's replies the
 * chat does not hold laid among them by `seq`. Note that the root stays as
 * the chat holds it, with the summary its row carries, which the chat's
 * reads freshen apart.
 */
export function withThreadReplies(
  messages: readonly ManagerChatLiveMessage[] | undefined,
  thread: readonly ManagerChatLiveMessage[] | undefined,
): readonly ManagerChatLiveMessage[] {
  if (thread === undefined || thread.length === 0) return messages ?? NO_MESSAGES;
  const read = new Map(thread.map((message) => [message.id, message] as const));
  const held = new Set((messages ?? []).map((message) => message.id));
  const replies = thread.filter((message) => !held.has(message.id));

  // Note that a message both hold stands as the thread's read last said it, its reactions and edits, the summary the chat's row carries staying with it.
  const laid = (messages ?? []).map((message) => {
    const fresher = read.get(message.id);

    if (fresher === undefined || fresher === message) return message;

    return message.thread === undefined ? fresher : { ...fresher, thread: message.thread };
  });

  return [...laid, ...replies].toSorted((one, other) => other.seq - one.seq);
}

/** A thread's gaps as its log lays them: its read's own, and the replies older than its newest pages read, between them and the message of seq `rootSeq` it stands on, a gap of their own; none of the latter before the root is held. */
export function threadGapsOf(
  thread: ThreadRead | undefined,
  rootSeq: number | undefined,
): readonly ThreadReadGap[] {
  const gaps = thread?.gaps ?? NO_GAPS;

  if (thread?.before === undefined || rootSeq === undefined) return gaps;

  return [...gaps, { above: thread.before, below: rootSeq }];
}

/** The message `messageId`'s thread stands on among a chat's messages held: itself where it is one of the chat's own, its root where it is a reply held, or the root whose summary names it among the replies asks stand on; none where none places it. */
export function heldThreadRootOf(
  messages: readonly ManagerChatLiveMessage[] | undefined,
  messageId: string,
): string | undefined {
  const held = messages?.find((message) => message.id === messageId);

  if (held !== undefined) return held.threadRoot ?? held.id;

  return messages?.find((message) => message.thread?.asked.includes(messageId) === true)?.id;
}
