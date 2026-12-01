// feed-card-model.ts -- what one card of the Inbox feed draws of its thread: the root, how many replies stand folded before the latest, those latest replies, and where New stands among them.

import {
  type NewLine,
  type NewLineMessage,
  type NewLineThread,
  newLineAt,
} from "@repo/features/new-line-model";

/** How many of a thread's replies its card draws, the latest: as many as the Manager threads read carries (`MANAGER_THREAD_REPLIES_SHOWN`). */
export const FEED_REPLIES_SHOWN = 3;

/** A thread as its card is drawn from: its root, its replies oldest first, how many it holds in all, and the reader's mark on it (`NewLineThread`). */
export interface FeedThread<Message extends NewLineMessage> extends NewLineThread {
  readonly root: Message | undefined;
  /** The replies the read holds, the oldest first: every one, or only the latest, as the Manager threads read carries them. */
  readonly replies: readonly Message[];
}

/** What a card draws of its thread. */
export interface FeedCardBody<Message> {
  readonly root: Message | undefined;
  /** How many replies stand folded between the root and the latest, said as "N earlier replies"; 0 where every reply is drawn, and none where some are folded but the read does not say how many. */
  readonly earlier: number | undefined;
  /** The latest replies, the oldest first: at most `FEED_REPLIES_SHOWN`, and those landing after them while the feed holds them. */
  readonly replies: readonly Message[];
  /** The place among `replies` New stands before; none where nothing drawn is new, or the whole thread is. */
  readonly newAt: number | undefined;
}

/**
 * What a card draws of `thread`: its root, then "N earlier replies" for
 * those before the latest `FEED_REPLIES_SHOWN`, then those latest, with New
 * where `line` stands among them (`newLineAt`): the line the feed holds for
 * the card, which stands where it stood as the card was first drawn while
 * the feed stays open (`@repo/features/new-line-model`). A feed that holds
 * the replies a card drew while it stays open hands them in (`shown`,
 * `@repo/features/shown-replies-model`), so a reply landing adds under them
 * rather than folding the oldest away.
 */
export function feedCardBody<Message extends NewLineMessage>(
  thread: FeedThread<Message>,
  line: NewLine,
  shown: readonly Message[] = thread.replies.slice(-FEED_REPLIES_SHOWN),
): FeedCardBody<Message> {
  return {
    root: thread.root,
    earlier:
      thread.replyCount === undefined ? undefined : Math.max(0, thread.replyCount - shown.length),
    replies: shown,
    newAt: newLineAt(shown, line),
  };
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
}

/**
 * What a card's foot stands: its thread's box, live, on every card on
 * screen, as the panel's feed card holds it, while the thread's box stands
 * nowhere else; the reply press otherwise, which draws no field, so a feed
 * of many threads builds a field only for the cards in view.
 */
export function feedFootOf(standing: FeedFootStanding): FeedFoot {
  return standing.onScreen && !standing.elsewhere ? FEED_FOOT.BOX : FEED_FOOT.PRESS;
}
