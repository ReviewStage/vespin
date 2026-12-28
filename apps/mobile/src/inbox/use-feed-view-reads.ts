import { feedViewDwell } from "@repo/features/feed-view-dwell";
import { type FeedDueItem, feedEntryRead } from "@repo/features/inbox-feed-model";
import { isUnread } from "@repo/features/inbox-list-model";
import { READ_MARK } from "@repo/features/read-mark";
import { ACT_KIND } from "@repo/host/acts";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { AppState } from "react-native";
import { useHostActs } from "../host/host-provider.js";
import type { PhoneFeedEntry } from "./use-inbox-feed.js";

const VIEW_TICK_MS = 200;

function markRefused(cause: unknown): void {
  console.error("Failed to mark as read.", cause);
}

export interface FeedViewReads {
  readonly inView: (key: string) => (inView: boolean) => void;
  readonly opened: (key: string) => void;
}

export function useFeedViewReads(entries: readonly PhoneFeedEntry[]): FeedViewReads {
  const acts = useHostActs();
  const dwell = useRef(feedViewDwell());
  const ticker = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const byKey = useRef(new Map<string, PhoneFeedEntry>());
  const inFront = useRef(false);

  useFocusEffect(
    useCallback(() => {
      inFront.current = true;
      dwell.current.restart(Date.now());

      return () => {
        inFront.current = false;
        dwell.current.restart(Date.now());
      };
    }, []),
  );

  useLayoutEffect(() => {
    byKey.current = new Map(entries.map((entry) => [entry.key, entry]));
  }, [entries]);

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

    if (AppState.currentState !== "active" || !inFront.current) {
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

  const opened = useCallback(
    (key: string) => {
      const entry = byKey.current.get(key);

      if (entry !== undefined) letGo(feedEntryRead(entry).dueItems);
    },
    [letGo],
  );

  return useMemo(() => ({ inView, opened }), [inView, opened]);
}
