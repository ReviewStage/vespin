/**
 * feed-view-reads.ts -- the Inbox feed's cards read as the reader views them, as Slack's Threads reads a thread: a card that stands half on screen for a second, in a window that is focused and shown, is read.
 *
 * One observer and one ticker stand for the whole feed, never one per
 * card: each card's element is watched under its key (`watch`), and while
 * any card stands in view, a ticker weighs how long each has stood there.
 * Time counts only while the window has focus and is shown; a blur or a
 * hidden window starts every card's second over. A card is told viewed
 * (`onView`) once per stay in view, and again only once it has left and
 * come back, or once something new happened on it (`activityOf`), so a
 * card the reader marks unread while it stands on screen stays unread
 * until they scroll it away and back.
 */

import { createContext, type RefObject, useContext, useEffect, useMemo, useRef } from "react";

/** How long a card stands in view before it reads as viewed, in milliseconds. */
const VIEW_DWELL_MS = 1_000;

/** How much of a card must stand on screen for it to count as in view. */
const VIEW_SHARE = 0.5;

/** Where the observer tells a card's share of the screen moved: often enough low that a card taller than the screen is told as it fills it. */
const VIEW_THRESHOLDS = [0, 0.05, 0.1, 0.2, 0.3, 0.4, VIEW_SHARE];

/** How often the ticker weighs the cards in view, in milliseconds. */
const VIEW_TICK_MS = 200;

/** Where the feed's cards are watched from. */
export interface FeedViewReads {
  /** Watches `element`, the card of `key`, until the answer is called. */
  readonly watch: (element: Element, key: string) => () => void;
  /** Holds the card of `key` as viewed for the rest of its stay in view, as a card the reader marked unread on screen stands, so a second not yet up never reads it back. */
  readonly keep: (key: string) => void;
}

const FeedViewReadsContext = createContext<FeedViewReads | undefined>(undefined);

/** Provides the feed's view reads to its cards. */
export const FeedViewReadsProvider = FeedViewReadsContext.Provider;

/** Watches the card `element` stands for, under `key`, while both stand; nothing outside a feed that reads by view. */
export function useViewedCard(element: Element | null, key: string): void {
  const reads = useContext(FeedViewReadsContext);

  useEffect(
    () => (reads === undefined || element === null ? undefined : reads.watch(element, key)),
    [reads, element, key],
  );
}

/** What the feed's view reads hold between ticks. */
interface HeldViews {
  /** Each card's key by the element watched for it. */
  readonly keys: Map<Element, string>;
  /** When each card in view came into view, or the window last came back to the reader. */
  readonly since: Map<string, number>;
  /** The activity each card stood at as it was last told viewed, which keeps it from being told again in the same stay. */
  readonly told: Map<string, number | undefined>;
  observer: IntersectionObserver | undefined;
  ticker: ReturnType<typeof setInterval> | undefined;
}

/** Whether a card stands in view: half of it on screen, or, for one taller than twice the screen, half the screen filled by it. */
function standsInView(entry: IntersectionObserverEntry): boolean {
  if (!entry.isIntersecting) return false;

  if (entry.intersectionRatio >= VIEW_SHARE) return true;
  const screen = entry.rootBounds?.height;

  return screen !== undefined && entry.intersectionRect.height >= screen * VIEW_SHARE;
}

/** Whether the reader can be looking at the window: it has focus and is shown. */
function windowLooked(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

/**
 * The feed's view reads (the module's head), watched from `root`, its
 * scroller, while the feed stands shown (`shown`): `onView` is told each
 * card's key as it is viewed, and `activityOf` answers what a card's newest
 * activity stands at, which a card viewed again reads past.
 */
export function useFeedViewReads({
  root,
  shown,
  activityOf,
  onView,
}: {
  root: RefObject<HTMLElement | null>;
  /** Whether the feed stands shown; a feed kept mounted but hidden, as a Manager's page's behind a panel, reads nothing. */
  shown: boolean;
  activityOf: (key: string) => number | undefined;
  onView: (key: string) => void;
}): FeedViewReads {
  // Note that the doors are read as they stand at each tick, so the observer outlives the renders that hand them.
  const doors = useRef({ shown, activityOf, onView });
  doors.current = { shown, activityOf, onView };

  const state = useRef<HeldViews>({
    keys: new Map(),
    since: new Map(),
    told: new Map(),
    observer: undefined,
    ticker: undefined,
  });

  useEffect(() => {
    const held = state.current;

    // Note that a blur or a hidden window starts each card's second over, so time away never counts.
    const restart = () => {
      const now = Date.now();

      for (const key of held.since.keys()) held.since.set(key, now);
    };

    window.addEventListener("focus", restart);
    document.addEventListener("visibilitychange", restart);

    return () => {
      window.removeEventListener("focus", restart);
      document.removeEventListener("visibilitychange", restart);
      held.observer?.disconnect();
      held.observer = undefined;

      if (held.ticker !== undefined) clearInterval(held.ticker);
      held.ticker = undefined;
    };
  }, []);

  return useMemo(() => {
    const held = state.current;

    const tick = () => {
      // Note that time the feed stands hidden, or the window unlooked at, never counts, so each card's second starts over.
      if (!doors.current.shown || !windowLooked()) {
        const now = Date.now();

        for (const key of held.since.keys()) held.since.set(key, now);

        return;
      }

      const now = Date.now();

      for (const [key, since] of held.since) {
        if (now - since < VIEW_DWELL_MS) continue;
        const activity = doors.current.activityOf(key);

        if (held.told.has(key) && (activity ?? 0) <= (held.told.get(key) ?? 0)) continue;
        held.told.set(key, activity);
        doors.current.onView(key);
      }
    };

    const follow = () => {
      if (held.since.size > 0 && held.ticker === undefined) {
        held.ticker = setInterval(tick, VIEW_TICK_MS);
      } else if (held.since.size === 0 && held.ticker !== undefined) {
        clearInterval(held.ticker);
        held.ticker = undefined;
      }
    };

    const seen = (entries: readonly IntersectionObserverEntry[]) => {
      for (const entry of entries) {
        const key = held.keys.get(entry.target);

        if (key === undefined) continue;

        if (standsInView(entry)) {
          if (!held.since.has(key)) held.since.set(key, Date.now());
        } else {
          // Note that a card leaving view may be told viewed again once it comes back.
          held.since.delete(key);
          held.told.delete(key);
        }
      }

      follow();
    };

    const observer = () => {
      held.observer ??= new IntersectionObserver(seen, {
        root: root.current,
        threshold: VIEW_THRESHOLDS,
      });

      return held.observer;
    };

    return {
      watch: (element, key) => {
        // Note that a window with no observer, as a test's may be, reads nothing by view.
        if (typeof IntersectionObserver === "undefined") return () => undefined;
        held.keys.set(element, key);
        observer().observe(element);

        return () => {
          held.observer?.unobserve(element);
          held.keys.delete(element);
          held.since.delete(key);
          held.told.delete(key);
          follow();
        };
      },
      keep: (key) => {
        if (held.since.has(key)) held.told.set(key, doors.current.activityOf(key));
      },
    };
  }, [root]);
}
