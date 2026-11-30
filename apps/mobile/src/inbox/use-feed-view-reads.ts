// use-feed-view-reads.ts -- the iOS Inbox feed's cards read as the reader views them, as the panel's feed reads them: a card half on screen for a second, while the app is in front, reads what of it is unread.

import { feedViewDwell } from "@repo/features/feed-view-dwell";
import { FEED_ENTRY } from "@repo/features/inbox-feed-model";
import { isUnread } from "@repo/features/inbox-list-model";
import { READ_MARK } from "@repo/features/read-mark";
import { ACT_KIND } from "@repo/host/acts";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { AppState } from "react-native";
import { useHostActs } from "../host/host-provider.js";
import type { PhoneFeedEntry } from "./use-inbox-feed.js";

/** How often the feed weighs the cards in view, in milliseconds, while one stands there. */
const VIEW_TICK_MS = 200;

/** Says on the console a mark the host refused, which the next delivery of the document corrects; no person pressed for it, so none is told. */
function markRefused(cause: unknown): void {
  console.error("A read mark did not go.", cause);
}

/**
 * Each card's door telling the feed whether it stands in view, by the
 * card's key (`FeedCard`'s `onInView`). One dwell and one ticker stand for
 * the whole feed (`@repo/features/feed-view-dwell`); time counts only while
 * the app is in front, its coming back starting each card's second over. A
 * card viewed is read as opening its thread reads it: its unread item, its
 * Manager thread and the asks folded into it, or its failed agent, never
 * acknowledging a notice, settling an ask, or letting a reminder come due
 * go. A card marked unread while it stands on screen stays unread until it
 * leaves the screen and comes back, or something new happens on it.
 */
export function useFeedViewReads(
  entries: readonly PhoneFeedEntry[],
): (key: string) => (inView: boolean) => void {
  const acts = useHostActs();
  const dwell = useRef(feedViewDwell());
  const ticker = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  // Note that the entries are read as they stand at each tick, so the ticker outlives the renders that hand them.
  const byKey = useRef(new Map<string, PhoneFeedEntry>());

  useLayoutEffect(() => {
    byKey.current = new Map(entries.map((entry) => [entry.key, entry]));
  }, [entries]);

  const read = useCallback(
    (entry: PhoneFeedEntry) => {
      const readItem = (itemId: string) =>
        acts[ACT_KIND.AGENTS_INBOX_READ_STATE]({ itemId, unread: false }).catch(markRefused);

      if (entry.kind === FEED_ENTRY.TASK_THREAD) {
        readItem(entry.item.id);

        return;
      }

      if (entry.kind === FEED_ENTRY.AGENT_FAILED) {
        acts[ACT_KIND.AGENTS_MARK_READ]({
          agentId: entry.agent.id,
          readMark: READ_MARK.READ,
        }).catch(markRefused);

        return;
      }

      const { agentId, rootId } = entry.thread;

      // Note that a thread's own reminder stands due until its mark is read past it, so a thread whose reminder came due keeps its mark, and its reminder, until the reader lets it go; an ask's reminder is the ask's own, which the mark leaves.
      if (!entry.threadDue) {
        acts[ACT_KIND.AGENTS_MARK_READ]({
          agentId,
          readMark: READ_MARK.READ,
          thread: rootId,
        }).catch(markRefused);
      }

      for (const { item } of entry.asks) if (isUnread(item)) readItem(item.id);
    },
    [acts],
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

  return useCallback(
    (key: string) => (inView: boolean) => {
      dwell.current.seen(key, inView, Date.now());
      follow();
    },
    [follow],
  );
}
