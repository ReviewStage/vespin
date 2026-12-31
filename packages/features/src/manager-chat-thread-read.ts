import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";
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
    thread.root?.threadRoot ??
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

export const THREAD_ASK_SEAT = {
  THREAD: "thread",
  COMPOSER: "composer",
  READING: "reading",
} as const;

export type ThreadAskSeat = (typeof THREAD_ASK_SEAT)[keyof typeof THREAD_ASK_SEAT];

export function threadAskSeat({
  askedAt,
  drawn,
  read,
  failed,
  seeking,
}: {
  readonly askedAt: number;
  readonly drawn: boolean;
  readonly read: ThreadRead | undefined;
  readonly failed: boolean;
  readonly seeking: boolean;
}): ThreadAskSeat {
  if (drawn) return THREAD_ASK_SEAT.THREAD;

  if (failed) return THREAD_ASK_SEAT.COMPOSER;

  const readPastAsk =
    threadMessagesOf(read)?.some((message) => message.createdAt >= askedAt) === true;

  return readPastAsk && !seeking ? THREAD_ASK_SEAT.COMPOSER : THREAD_ASK_SEAT.READING;
}

export function threadGapsOf(
  thread: ThreadRead | undefined,
  rootSeq: number | undefined,
): readonly ThreadReadGap[] {
  const gaps = thread?.gaps ?? NO_GAPS;

  if (thread?.before === undefined || rootSeq === undefined) return gaps;

  return [...gaps, { above: thread.before, below: rootSeq }];
}

export function threadOlderBefore(
  thread: Pick<ThreadRead, "before" | "gaps"> | undefined,
): number | undefined {
  return thread?.gaps?.[0]?.above ?? thread?.before;
}

function rootCounts(reply: ManagerChatLiveMessage): boolean {
  return !(reply.settlesAsk === true && reply.authorKind === MANAGER_CHAT_AUTHOR.PERSON);
}

export function rootMissesReplies(
  root: Pick<ManagerChatLiveMessage, "thread">,
  replies: readonly ManagerChatLiveMessage[],
): boolean {
  return (root.thread?.count ?? 0) > replies.filter(rootCounts).length;
}

export const HELD_GAP = Number.MAX_SAFE_INTEGER;

export function heldThreadRead(
  agentId: string,
  named: string,
  chat: readonly ManagerChatLiveMessage[] | undefined,
  threads: readonly ManagerThreadView[] | undefined,
): ThreadRead | undefined {
  const rootId = heldThreadRootOf(chat, named) ?? named;
  const listed = threads?.find((each) => each.agentId === agentId && each.rootId === rootId);
  const root = chat?.find((message) => message.id === rootId) ?? listed?.root;

  if (root === undefined) return undefined;

  const replies = withThreadReplies(
    listed?.replies,
    chat?.filter((message) => message.threadRoot === rootId),
  ).toSorted((one, other) => other.seq - one.seq);

  const messages = replies.filter((message) => message.settlesAsk !== true);
  const counted = listed !== undefined || root.thread !== undefined;

  const whole =
    counted && messages.length >= (listed?.replyCount ?? 0) && !rootMissesReplies(root, replies);

  return whole ? { messages, root } : { messages, root, before: HELD_GAP };
}

export function withHeldReplies<Read extends ThreadRead>(
  kept: Read,
  held: ThreadRead | undefined,
): Read {
  const newest = kept.messages[0]?.seq ?? kept.root?.seq;

  if (held === undefined || newest === undefined) return kept;
  const fresh = held.messages.filter((message) => message.seq > newest);

  if (fresh.length === 0) return kept;
  const last = kept.messages.find((message) => message.settlesAsk !== true)?.id;

  const joins =
    held.before === undefined ||
    (last !== undefined && held.messages.some((message) => message.id === last));

  return {
    ...kept,
    messages: [...fresh, ...kept.messages],
    gaps: joins ? kept.gaps : [{ above: HELD_GAP, below: newest }, ...(kept.gaps ?? NO_GAPS)],
  };
}

export function missesHeldReplies(read: ThreadRead | undefined): boolean {
  return read?.before === HELD_GAP || read?.gaps?.some((gap) => gap.above === HELD_GAP) === true;
}

export function anchoredThreadRead(thread: ThreadRead, anchor: string): ThreadRead | undefined {
  const at = thread.messages.find((message) => message.id === anchor)?.seq;

  if (at === undefined || !thread.messages.some((message) => message.seq < at)) return undefined;

  return {
    ...thread,
    messages: thread.messages.filter((message) => message.seq >= at),
    before: HELD_GAP,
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
