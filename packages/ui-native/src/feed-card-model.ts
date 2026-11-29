// feed-card-model.ts -- what one card of the Inbox feed draws of its thread: the root, how many replies stand folded before the latest, those latest replies, and where New stands among them.

/** How many of a thread's replies its card draws, the latest: as many as the Manager threads read carries (`MANAGER_THREAD_REPLIES_SHOWN`). */
export const FEED_REPLIES_SHOWN = 3;

/** What a card weighs a message by: when it was sent, and whether the reader sent it. */
type Weighed = { readonly at: number; readonly own: boolean };

/** A thread as its card is drawn from: its root, its replies oldest first, how many it holds in all, and the reader's mark on it. */
export interface FeedThread<Message extends Weighed> {
  /** Its first message; none where the read holds only its latest, as an Inbox row's tail of a long thread. */
  readonly root: Message | undefined;
  /** The replies the read holds, the oldest first: every one, or only the latest, as the Manager threads read carries them. */
  readonly replies: readonly Message[];
  /** How many replies the thread holds in all, those the read leaves out among them; none where the read does not say. */
  readonly replyCount: number | undefined;
  /** Whether something of the thread is new to the reader. */
  readonly unread: boolean;
  /** The instant the reader read it through, every message sent after it new; none where the thread keeps no such mark, as an Inbox item keeps only whether it is unread. */
  readonly readThrough?: number | null | undefined;
}

/** What a card draws of its thread. */
export interface FeedCardBody<Message> {
  readonly root: Message | undefined;
  /** How many replies stand folded between the root and the latest, said as "N earlier replies"; 0 where every reply is drawn, and none where some are folded but the read does not say how many. */
  readonly earlier: number | undefined;
  /** The latest replies, the oldest first, at most `FEED_REPLIES_SHOWN`. */
  readonly replies: readonly Message[];
  /** The place among `replies` New stands before; none where nothing drawn is new, or the whole thread is. */
  readonly newAt: number | undefined;
}

/**
 * Where New stands among the replies drawn: before the first one someone
 * else sent after the reader's mark, or at the top of them where the first
 * new reply is folded among the earlier ones; where the thread keeps no
 * mark, before its newest reply someone else sent. None for a thread read,
 * and none where the root itself is new, since then the whole card is.
 */
function newPlace<Message extends Weighed>(
  thread: FeedThread<Message>,
  shown: readonly Message[],
  folded: readonly Message[],
): number | undefined {
  if (!thread.unread) return undefined;

  const { readThrough } = thread;

  if (readThrough === undefined || readThrough === null) {
    const newest = shown.findLastIndex((reply) => !reply.own);

    return newest < 0 ? undefined : newest;
  }

  if (thread.root !== undefined && thread.root.at > readThrough) return undefined;

  const fresh = (reply: Message) => !reply.own && reply.at > readThrough;
  const first = shown.findIndex(fresh);

  if (first < 0) return undefined;

  // Note that a new reply folded among the earlier ones puts New over every reply drawn, since each came after it.
  return folded.some(fresh) ? 0 : first;
}

/**
 * What a card draws of `thread`: its root, then "N earlier replies" for
 * those before the latest `FEED_REPLIES_SHOWN`, then those latest, with New
 * before the first of them that is new to the reader (`newPlace`).
 */
export function feedCardBody<Message extends Weighed>(
  thread: FeedThread<Message>,
): FeedCardBody<Message> {
  const shown = thread.replies.slice(-FEED_REPLIES_SHOWN);
  const folded = thread.replies.slice(0, -FEED_REPLIES_SHOWN);

  return {
    root: thread.root,
    earlier:
      thread.replyCount === undefined ? undefined : Math.max(0, thread.replyCount - shown.length),
    replies: shown,
    newAt: newPlace(thread, shown, folded),
  };
}

/** What a card's fold of its earlier replies says: "1 earlier reply", "12 earlier replies", or "Earlier replies" where the read does not say how many. */
export function earlierRepliesWords(count: number | undefined): string {
  if (count === undefined) return "Earlier replies";

  return count === 1 ? "1 earlier reply" : `${count} earlier replies`;
}

/** What a card's foot stands: its reply press, which draws no field, or its thread's own box, live. */
export const FEED_FOOT = { PRESS: "press", BOX: "box" } as const;

export type FeedFoot = (typeof FEED_FOOT)[keyof typeof FEED_FOOT];

/** What a card's foot is chosen by. */
export interface FeedFootStanding {
  /** Whether the card stands on screen, as the list's lazy stack builds it, or near it. */
  readonly onScreen: boolean;
  /** Whether the thread's own box already stands elsewhere, such as its own page, so the card's would be a second box over one thread. */
  readonly elsewhere: boolean;
  /** Whether an open ask of the thread waits on the reader, whose controls stand inside the box. */
  readonly asks: boolean;
  /** Whether the reader opened the card's box from its press. */
  readonly opened: boolean;
}

/**
 * What a card's foot stands: its thread's box, live, only while the card is
 * on screen and the thread's box stands nowhere else, and only where an ask
 * waits on the reader, whose controls stand in it, or the reader opened it;
 * the reply press otherwise, so a feed of many threads builds a field only
 * for the few cards in view that need one.
 */
export function feedFootOf(standing: FeedFootStanding): FeedFoot {
  const { onScreen, elsewhere, asks, opened } = standing;

  return onScreen && !elsewhere && (asks || opened) ? FEED_FOOT.BOX : FEED_FOOT.PRESS;
}
