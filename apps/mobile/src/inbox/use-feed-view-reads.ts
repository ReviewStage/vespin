// use-feed-view-reads.ts -- the iOS Inbox feed's cards read as the reader views them, as the panel's feed reads them: a card half on screen for a second, while the app is in front, reads what of it is unread and lets its reminder come due go.

import { feedViewDwell } from "@repo/features/feed-view-dwell";
import { type FeedDueItem, feedEntryRead } from "@repo/features/inbox-feed-model";
import { isUnread } from "@repo/features/inbox-list-model";
import { READ_MARK } from "@repo/features/read-mark";
import { ACT_KIND } from "@repo/host/acts";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { AppState } from "react-native";
import { useHostActs } from "../host/host-provider.js";
import type { PhoneFeedEntry } from "./use-inbox-feed.js";

/** How often the feed weighs the cards in view, in milliseconds, while one stands there. */
const VIEW_TICK_MS = 200;

/** Says on the console a mark the host refused, which the next delivery of the document corrects; no person pressed for it, so none is told. */
function markRefused(cause: unknown): void {
  console.error("A read mark did not go.", cause);
}

/** The feed's doors for its cards' reads (`useFeedViewReads`). */
export interface FeedViewReads {
  /** Each card's door telling the feed whether it stands in view, by the card's key. */
  readonly inView: (key: string) => (inView: boolean) => void;
  /** Tells the feed the card of `key` was opened, which lets go of its reminders come due. */
  readonly opened: (key: string) => void;
}

/**
 * Each card's door telling the feed whether it stands in view, by the
 * card's key (`FeedCard`'s `onInView`). One dwell and one ticker stand for
 * the whole feed (`@repo/features/feed-view-dwell`); time counts only while
 * the app is in front, its coming back starting each card's second over. A
 * card viewed is read as opening its thread reads it: its unread item, its
 * Manager thread and the asks folded into it, or its failed agent, and each
 * reminder of it come due let go, as Slack's Threads settles a reminder
 * seen; never acknowledging a notice, settling an ask, or letting a
 * reminder still ahead go. A card marked unread while it stands on screen stays unread until it
 * leaves the screen and comes back, or something new happens on it.
 */
export function useFeedViewReads(entries: readonly PhoneFeedEntry[]): FeedViewReads {
  const acts = useHostActs();
  const dwell = useRef(feedViewDwell());
  const ticker = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  // Note that the entries are read as they stand at each tick, so the ticker outlives the renders that hand them.
  const byKey = useRef(new Map<string, PhoneFeedEntry>());

  useLayoutEffect(() => {
    byKey.current = new Map(entries.map((entry) => [entry.key, entry]));
  }, [entries]);

  // Note that each names when its reminder came due, so a reminder set again since, on another device or while the phone was offline, stands.
  const letGo = useCallback(
    (dueItems: readonly FeedDueItem<{ readonly id: string }>[]) => {
      for (const { item, dueAt } of dueItems) {
        acts[ACT_KIND.AGENTS_INBOX_REMIND]({ itemId: item.id, until: null, dueAt }).catch(
          markRefused,
        );
      }
    },
    [acts],
  );

  // Note that what a view reads is the feed model's (`feedEntryRead`), as the panel's feed reads it.
  const read = useCallback(
    (entry: PhoneFeedEntry) => {
      const { mark, items, dueItems } = feedEntryRead(entry);

      if (mark !== undefined) {
        acts[ACT_KIND.AGENTS_MARK_READ](
          mark.thread === undefined
            ? { agentId: mark.agentId, readMark: READ_MARK.READ }
            : { agentId: mark.agentId, readMark: READ_MARK.READ, thread: mark.thread },
        ).catch(markRefused);
      }

      for (const item of items) {
        if (isUnread(item)) {
          acts[ACT_KIND.AGENTS_INBOX_READ_STATE]({ itemId: item.id, unread: false }).catch(
            markRefused,
          );
        }
      }

      letGo(dueItems);
    },
    [acts, letGo],
  );

  const tick = useCallback(() => {
    const now = Date.now();

    if (AppState.currentState !== "active") {
      dwell.current.restart(now);

      return;
    }

    for (const key of dwell.current.viewed(now, (each) => byKey.current.get(each)?.activityAt)) {
      const entry = byKey.current.get(key);

      if (entry?.unread === true) read(entry);
    }
  }, [read]);

  const follow = useCallback(() => {
    const watching = dwell.current.watching();

    if (watching && ticker.current === undefined) {
      ticker.current = setInterval(tick, VIEW_TICK_MS);
    } else if (!watching && ticker.current !== undefined) {
      clearInterval(ticker.current);
      ticker.current = undefined;
    }
  }, [tick]);

  useEffect(() => {
    // Note that the app coming back to the front starts each card's second over, so time away never counts.
    const heard = AppState.addEventListener("change", (state) => {
      if (state === "active") dwell.current.restart(Date.now());
    });

    return () => {
      heard.remove();

      if (ticker.current !== undefined) clearInterval(ticker.current);
      ticker.current = undefined;
    };
  }, []);

  const inView = useCallback(
    (key: string) => (inView: boolean) => {
      dwell.current.seen(key, inView, Date.now());
      follow();
    },
    [follow],
  );

  // Note that the thread screen reads what it opens, so opening lets go of the card's reminders come due alone, which the item it reads no longer carries.
  const opened = useCallback(
    (key: string) => {
      const entry = byKey.current.get(key);

      if (entry !== undefined) letGo(feedEntryRead(entry).dueItems);
    },
    [letGo],
  );

  return useMemo(() => ({ inView, opened }), [inView, opened]);
}
