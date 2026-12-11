import type { InboxItem } from "./inbox-wire.js";
import {
  type ChatThreadAsk,
  type ChatThreadReplies,
  chatThreadReplies,
  chatThreadSummaryReplies,
} from "./manager-chat-ask.js";
import {
  MANAGER_CHAT_TOP_PAGE,
  type ManagerChatAuthor,
  type ManagerChatLiveMessage,
  type ManagerChatThreadSummary,
} from "./manager-chat-live.js";
import { MANAGER_THREADS_PAGE, type ManagerThreadView } from "./manager-threads-live.js";

interface CountedReply {
  readonly id: string;
  readonly createdAt: number;
  readonly inboxMessageId?: string | null;
  readonly authorKind: ManagerChatAuthor;
  readonly authorUserId: string | null;
  readonly authorName: string;
  readonly slackAuthorPicture?: string;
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

export function chatRowThreadReplies<Item extends Pick<InboxItem, "key">>(
  replies: readonly CountedReply[],
  asks: readonly ChatThreadAsk<Item>[],
  summary: ManagerChatThreadSummary | undefined,
): ChatThreadReplies {
  const read = chatThreadReplies(replies, asks);

  if (summary === undefined) return read;
  const summarized = chatThreadSummaryReplies(summary, asks);

  return replies.length > 0 && read.count >= summarized.count ? read : summarized;
}
