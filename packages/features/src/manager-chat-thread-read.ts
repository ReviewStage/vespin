import type { ManagerChatLiveMessage } from "./manager-chat-live.js";
import type { ManagerThreadView } from "./manager-threads-live.js";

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

export function heldThreadRootOf(
  messages: readonly ManagerChatLiveMessage[] | undefined,
  messageId: string,
): string | undefined {
  const held = messages?.find((message) => message.id === messageId);

  if (held !== undefined) return held.threadRoot ?? held.id;

  return messages?.find((message) => message.thread?.asked.includes(messageId) === true)?.id;
}

export interface DrawnRead {
  readonly keys: ReadonlySet<string>;
  readonly newest: number | undefined;
}

interface KeptSend<Sending> {
  readonly message: Sending;
  readonly seq: number | undefined;
}

export type KeptSends<Sending> = ReadonlyMap<string, KeptSend<Sending>>;

export interface SendingKept<Sending> {
  readonly kept: KeptSends<Sending>;
  readonly sending: readonly Sending[];
}

export function drawnOf(
  messages: readonly { readonly clientKey: string; readonly seq: number }[],
): DrawnRead {
  return {
    keys: new Set(messages.map((message) => message.clientKey)),
    newest: messages.reduce<number | undefined>(
      (newest, message) => (newest === undefined ? message.seq : Math.max(newest, message.seq)),
      undefined,
    ),
  };
}

export function threadDrawn(thread: ManagerThreadView): DrawnRead {
  return drawnOf([thread.root, ...thread.askedEarlier, ...thread.replies]);
}

function drawnPast(drawn: DrawnRead, seq: number | undefined): boolean {
  return seq !== undefined && drawn.newest !== undefined && drawn.newest > seq;
}

export function sendingUntilDrawn<
  Sending extends {
    readonly clientKey: string;
    readonly sentAt: number;
    readonly refused?: unknown;
  },
>(
  kept: KeptSends<Sending>,
  sending: readonly Sending[],
  drawn: DrawnRead,
  stored: ReadonlyMap<string, number>,
): SendingKept<Sending> {
  const standing = new Set(sending.map((message) => message.clientKey));
  const next = new Map<string, KeptSend<Sending>>();
  const landing: Sending[] = [];

  for (const [clientKey, each] of kept) {
    if (standing.has(clientKey) || drawn.keys.has(clientKey)) continue;
    const seq = each.seq ?? stored.get(clientKey);

    if (drawnPast(drawn, seq)) continue;
    next.set(clientKey, { message: each.message, seq });
    landing.push(each.message);
  }

  for (const message of sending) {
    if (message.refused !== undefined) continue;
    next.set(message.clientKey, { message, seq: stored.get(message.clientKey) });
  }

  return {
    kept: next,
    sending:
      landing.length === 0
        ? sending
        : [...landing, ...sending].toSorted((a, b) => a.sentAt - b.sentAt),
  };
}
