import type { InboxItem } from "./inbox-wire.js";
import {
  type ChatThreadAsk,
  type ChatThreadReplier,
  type ChatThreadReplies,
  chatThreadReplies,
  chatThreadSummaryReplies,
} from "./manager-chat-ask.js";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_TOP_PAGE,
  type ManagerChatAuthor,
  type ManagerChatLiveMessage,
  type ManagerChatThreadSummary,
} from "./manager-chat-live.js";
import { MANAGER_THREADS_PAGE, type ManagerThreadView } from "./manager-threads-live.js";

interface CountedReply {
  readonly id: string;
  readonly clientKey?: string | null;
  readonly createdAt: number;
  readonly inboxMessageId?: string | null;
  readonly authorKind: ManagerChatAuthor;
  readonly authorUserId: string | null;
  readonly authorName: string;
  readonly slackAuthorPicture?: string;
}

export interface PendingThreadReply {
  readonly clientKey: string;
  readonly sentAt: number;
  readonly sentBy?: string | undefined;
  readonly authorName?: string | undefined;
  readonly refused?: unknown;
}

type ReaderThreadCount = Pick<ManagerThreadView, "replyCount" | "lastActivityAt"> & {
  readonly replies: readonly Pick<ManagerThreadView["replies"][number], "id">[];
  readonly askedEarlier: readonly Pick<ManagerThreadView["askedEarlier"][number], "id">[];
};

export interface ThreadFollowing {
  readonly live: boolean;
  readonly thread?: ReaderThreadCount | undefined;
  readonly open?: Pick<ManagerChatThreadSummary, "count" | "lastAt" | "asked"> | undefined;
}

function freshParts(
  summary: ManagerChatThreadSummary,
  { thread, open }: ThreadFollowing,
): Pick<ManagerChatThreadSummary, "count" | "lastAt" | "asked"> {
  if (thread !== undefined) {
    const held = [...thread.askedEarlier, ...thread.replies].map(({ id }) => id);

    return {
      count: thread.replyCount,
      lastAt: thread.lastActivityAt,
      asked: [...new Set([...summary.asked, ...held])],
    };
  }

  if (open === undefined) return summary;

  return {
    count: open.count,
    lastAt: open.lastAt,
    asked: [...new Set([...summary.asked, ...open.asked])],
  };
}

export function newestChatPage(
  messages: readonly Pick<ManagerChatLiveMessage, "id" | "threadRoot">[] | undefined,
): ReadonlySet<string> {
  const top = (messages ?? []).filter((message) => message.threadRoot === null);

  return new Set(top.slice(0, MANAGER_CHAT_TOP_PAGE).map((message) => message.id));
}

export function newestReaderThread<
  Thread extends Pick<ManagerThreadView, "agentId" | "rootId" | "latestSeq">,
>(threads: readonly Thread[], agentId: string, root: string): Thread | undefined {
  return threads
    .toSorted((one, other) => other.latestSeq - one.latestSeq)
    .slice(0, MANAGER_THREADS_PAGE)
    .find((each) => each.agentId === agentId && each.rootId === root);
}

export function fresherThreadSummary(
  summary: ManagerChatThreadSummary,
  following: ThreadFollowing,
): ManagerChatThreadSummary {
  if (following.live) return summary;
  const fresh = freshParts(summary, following);

  return fresh.count === summary.count &&
    fresh.lastAt === summary.lastAt &&
    fresh.asked.length === summary.asked.length
    ? summary
    : { ...summary, ...fresh };
}

function replierKey(replier: ChatThreadReplier): string {
  return replier.kind === MANAGER_CHAT_AUTHOR.AGENT
    ? MANAGER_CHAT_AUTHOR.AGENT
    : (replier.userId ?? replier.name);
}

function pendingRepliesOf(
  replies: readonly CountedReply[],
  sending: readonly PendingThreadReply[] | undefined,
): readonly PendingThreadReply[] {
  if (sending === undefined || sending.length === 0) return [];
  const confirmed = new Set<string>();

  for (const reply of replies) {
    confirmed.add(reply.id);

    if (reply.clientKey != null && reply.clientKey !== "") confirmed.add(reply.clientKey);
  }

  const seen = new Set<string>();

  return sending.filter((message) => {
    if (
      message.refused !== undefined ||
      confirmed.has(message.clientKey) ||
      seen.has(message.clientKey)
    ) {
      return false;
    }

    seen.add(message.clientKey);

    return true;
  });
}

function withPendingReplies(
  base: ChatThreadReplies,
  pending: readonly PendingThreadReply[],
): ChatThreadReplies {
  if (pending.length === 0) return base;
  const seen = new Set(base.repliers.map(replierKey));
  const repliers: ChatThreadReplier[] = [...base.repliers];

  for (const message of pending) {
    const userId = message.sentBy ?? null;
    const name = message.authorName ?? "";

    if (userId === null && name === "") continue;
    const replier: ChatThreadReplier = { kind: MANAGER_CHAT_AUTHOR.PERSON, userId, name };
    const who = replierKey(replier);

    if (seen.has(who)) continue;
    seen.add(who);
    repliers.push(replier);
  }

  const latest = [
    ...(base.lastAt === undefined ? [] : [base.lastAt]),
    ...pending.map((message) => message.sentAt),
  ];

  return {
    count: base.count + pending.length,
    lastAt: latest.length === 0 ? undefined : Math.max(...latest),
    repliers,
  };
}

export function chatRowThreadReplies<Item extends Pick<InboxItem, "key">>(
  replies: readonly CountedReply[],
  asks: readonly ChatThreadAsk<Item>[],
  summary: ManagerChatThreadSummary | undefined,
  sending?: readonly PendingThreadReply[] | undefined,
): ChatThreadReplies {
  const read = chatThreadReplies(replies, asks);

  const base =
    summary === undefined
      ? read
      : (() => {
          const summarized = chatThreadSummaryReplies(summary, asks);

          return replies.length > 0 && read.count >= summarized.count ? read : summarized;
        })();

  return withPendingReplies(base, pendingRepliesOf(replies, sending));
}
