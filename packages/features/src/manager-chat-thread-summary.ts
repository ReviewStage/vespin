/**
 * manager-chat-thread-summary.ts -- the summary a Manager's chat row draws of its thread: counted from its replies where they are held, else from the row's own summary as fresh as the reads following the thread say, the Inbox's answers on its asks beside it.
 *
 * Where a chat is read by its own messages (`MANAGER_CHAT_PAGING.TOP`), its
 * pages carry none of the replies, and each row carries its thread's
 * summary (`ManagerChatThreadSummary`) in their place. A row the chat's
 * newest page holds is answered anew by its live read as the thread moves,
 * so its summary is the service's word now; a row of an older page stands as
 * that page was read, so the reads that follow the thread now stand for it:
 * the reader's threads where their newest page holds it, else the thread's
 * own read while it stands open. Every client draws a row's summary by
 * these rules, so the panel's chat and the iOS app's count alike.
 */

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

/** A reply as a thread's summary counts it. */
interface CountedReply {
  readonly id: string;
  readonly createdAt: number;
  readonly inboxMessageId?: string | null;
  readonly authorKind: ManagerChatAuthor;
  readonly authorUserId: string | null;
  readonly authorName: string;
}

/** The thread as the reader's threads read says it now: how many replied, when last, and the replies it holds, among them every one an ask stands on (`askedEarlier`), by id. */
type ReaderThreadCount = Pick<ManagerThreadView, "replyCount" | "lastActivityAt"> & {
  readonly replies: readonly Pick<ManagerThreadView["replies"][number], "id">[];
  readonly askedEarlier: readonly Pick<ManagerThreadView["askedEarlier"][number], "id">[];
};

/** What follows a row's thread now, beside the page the row was read on. */
export interface ThreadFollowing {
  /** Whether the chat's newest page holds the row, so its summary is the service's word now (`newestChatPage`). */
  readonly live: boolean;
  /** The thread's row of the reader's threads, answered live this session, where their newest page holds it (`newestReaderThread`). */
  readonly thread?: ReaderThreadCount | undefined;
  /** The thread's root as its own read summarizes it while the thread stands open, answered live this session: the whole thread's word however few of its replies the read holds. */
  readonly open?: Pick<ManagerChatThreadSummary, "count" | "lastAt" | "asked"> | undefined;
}

/** The count, time, and replies asks may stand on of a thread, as the reads following it say now, or `summary`'s where none says more (`fresherThreadSummary`). */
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

/** The chat's own messages its newest page holds, by id, as its live read answers them anew (`MANAGER_CHAT_TOP_PAGE`), from its messages held, newest first. */
export function newestChatPage(
  messages: readonly Pick<ManagerChatLiveMessage, "id" | "threadRoot">[] | undefined,
): ReadonlySet<string> {
  const top = (messages ?? []).filter((message) => message.threadRoot === null);

  return new Set(top.slice(0, MANAGER_CHAT_TOP_PAGE).map((message) => message.id));
}

/** The thread on `root` of the Manager `agentId`, where the newest page of the reader's `threads` holds it, as their live read answers it anew; none past that page, whose rows stand as they were read. */
export function newestReaderThread<
  Thread extends Pick<ManagerThreadView, "agentId" | "rootId" | "latestSeq">,
>(threads: readonly Thread[], agentId: string, root: string): Thread | undefined {
  return threads
    .toSorted((one, other) => other.latestSeq - one.latestSeq)
    .slice(0, MANAGER_THREADS_PAGE)
    .find((each) => each.agentId === agentId && each.rootId === root);
}

/**
 * `summary` as fresh as `following` says it now: as it stands on a row the
 * chat's newest page holds; else as the reader's threads count it, where
 * they hold it; else as the thread's own read summarizes its root while it
 * stands open, the replies asks may stand on that either names joining the
 * row's own (`asked`), so an ask a reply carried since the row's page was
 * read marks the row and its Inbox answer counts. Note that a read is
 * weighed by when it answered,
 * never by its replies' times, which a rewind moves back, so a caller hands
 * only reads answered live this session, never what a launch kept. The
 * same summary comes back where nothing moved, so a row memoized on it
 * holds still.
 */
export function fresherThreadSummary(
  summary: ManagerChatThreadSummary,
  following: ThreadFollowing,
): ManagerChatThreadSummary {
  if (following.live) return summary;
  const fresh = freshParts(summary, following);

  // Note that the replies asks may stand on only grow on the summary's, so the same count of them names the same replies.
  return fresh.count === summary.count &&
    fresh.lastAt === summary.lastAt &&
    fresh.asked.length === summary.asked.length
    ? summary
    : { ...summary, ...fresh };
}

/**
 * The replies a chat row's thread summary counts and faces: those held of
 * it (`chatThreadReplies`) where the row carries no summary, or where they
 * hold at least as many as it says; else its summary's
 * (`chatThreadSummaryReplies`). Either way the answers its `asks` were given
 * in the Inbox stand among them, as its thread lays them. Note that replies
 * read a page at a time may hold fewer than the thread does, so they count
 * only where they hold at least the summary's.
 */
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
