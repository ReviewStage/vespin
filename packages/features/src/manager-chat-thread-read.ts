import type { ManagerChatLiveMessage } from "./manager-chat-live.js";
import {
  type ManagerThreadMessage,
  type ManagerThreadView,
  withChatReplies,
} from "./manager-threads-live.js";
import type { NewLineMessage } from "./new-line-model.js";

export interface ThreadReadGap {
  readonly above: number;
  readonly below: number;
}

export interface ThreadRead {
  readonly messages: readonly ManagerChatLiveMessage[];
  readonly root?: ManagerChatLiveMessage | undefined;
  readonly before?: number | undefined;
  readonly gaps?: readonly ThreadReadGap[] | undefined;
}

const NO_MESSAGES: readonly ManagerChatLiveMessage[] = [];

const NO_GAPS: readonly ThreadReadGap[] = [];

export function threadRootOf(
  threads: readonly ManagerThreadView[] | undefined,
  agentId: string,
  messageId: string,
): string | undefined {
  return threads?.find(
    (each) => each.agentId === agentId && each.replies.some((reply) => reply.id === messageId),
  )?.rootId;
}

export function rootOfThreadRead(thread: ThreadRead | undefined): string | undefined {
  if (thread === undefined) return undefined;

  return (
    thread.root?.id ??
    thread.messages.find((message) => message.threadRoot !== null)?.threadRoot ??
    undefined
  );
}

export function threadMessagesOf(
  thread: ThreadRead | undefined,
): readonly ManagerChatLiveMessage[] | undefined {
  if (thread?.root === undefined) return thread?.messages;

  return [...thread.messages, thread.root];
}

export function withThreadReplies(
  messages: readonly ManagerChatLiveMessage[] | undefined,
  thread: readonly ManagerChatLiveMessage[] | undefined,
): readonly ManagerChatLiveMessage[] {
  if (thread === undefined || thread.length === 0) return messages ?? NO_MESSAGES;
  const read = new Map(thread.map((message) => [message.id, message] as const));
  const held = new Set((messages ?? []).map((message) => message.id));
  const replies = thread.filter((message) => !held.has(message.id));

  const laid = (messages ?? []).map((message) => {
    const fresher = read.get(message.id);

    if (fresher === undefined || fresher === message) return message;

    return message.thread === undefined ? fresher : { ...fresher, thread: message.thread };
  });

  return [...laid, ...replies].toSorted((one, other) => other.seq - one.seq);
}

export function threadGapsOf(
  thread: ThreadRead | undefined,
  rootSeq: number | undefined,
): readonly ThreadReadGap[] {
  const gaps = thread?.gaps ?? NO_GAPS;

  if (thread?.before === undefined || rootSeq === undefined) return gaps;

  return [...gaps, { above: thread.before, below: rootSeq }];
}

export function anchoredThreadRead(
  thread: ThreadRead,
  anchor: string,
  cursor: number,
): ThreadRead | undefined {
  const at = thread.messages.find((message) => message.id === anchor)?.seq;

  if (at === undefined || !thread.messages.some((message) => message.seq < at)) return undefined;

  return {
    ...thread,
    messages: thread.messages.filter((message) => message.seq >= at),
    before: cursor,
    gaps: (thread.gaps ?? NO_GAPS).filter((gap) => gap.below >= at),
  };
}

export const THREAD_LANDING = { REVEAL: "reveal", SEEK: "seek" } as const;

export type ThreadLanding =
  | { readonly kind: typeof THREAD_LANDING.REVEAL }
  | { readonly kind: typeof THREAD_LANDING.SEEK; readonly before: number };

export function threadLandingOf(
  drawn: boolean,
  live: Pick<ThreadRead, "before" | "gaps"> | undefined,
): ThreadLanding | undefined {
  if (drawn) return { kind: THREAD_LANDING.REVEAL };
  const before = live?.gaps?.[0]?.above ?? live?.before;

  return before === undefined ? undefined : { kind: THREAD_LANDING.SEEK, before };
}

export function heldThreadRootOf(
  messages: readonly ManagerChatLiveMessage[] | undefined,
  messageId: string,
): string | undefined {
  const held = messages?.find((message) => message.id === messageId);

  if (held !== undefined) return held.threadRoot ?? held.id;

  return messages?.find((message) => message.thread?.asked.includes(messageId) === true)?.id;
}

export function cardThreadOf(
  thread: ManagerThreadView,
  chat: readonly ManagerChatLiveMessage[] | undefined,
  read: ThreadRead | undefined,
): ManagerThreadView {
  return withChatReplies(thread, withThreadReplies(chat, threadMessagesOf(read)));
}

export function threadLineMessage(
  message: Pick<ManagerChatLiveMessage, "id" | "createdAt" | "authorUserId">,
  readerId: string | undefined,
): NewLineMessage {
  return { id: message.id, at: message.createdAt, own: message.authorUserId === readerId };
}

export function openedEarlierOf(
  held: readonly ManagerChatLiveMessage[],
  thread: Pick<ManagerThreadView, "rootId" | "agentId">,
  recent: readonly Pick<ManagerChatLiveMessage, "seq">[],
  latest: readonly Pick<ManagerChatLiveMessage, "id">[],
): readonly ManagerThreadMessage[] {
  const drawn = new Set(latest.map((reply) => reply.id));
  const oldest = Math.min(...recent.map((reply) => reply.seq));

  return held
    .filter(
      (message) =>
        message.threadRoot === thread.rootId && message.seq < oldest && !drawn.has(message.id),
    )
    .toSorted((one, other) => one.seq - other.seq)
    .map((message): ManagerThreadMessage => ({ ...message, agentId: thread.agentId }));
}
