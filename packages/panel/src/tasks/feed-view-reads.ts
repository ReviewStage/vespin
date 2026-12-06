import {
  createContext,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from "react";

const VIEW_DWELL_MS = 1_000;

const VIEW_SHARE = 0.5;

const VIEW_THRESHOLDS = [0, 0.05, 0.1, 0.2, 0.3, 0.4, VIEW_SHARE];

const VIEW_TICK_MS = 200;

export interface FeedViewReads {
  readonly watch: (element: Element, key: string) => () => void;
  readonly keep: (key: string) => void;
}

const FeedViewReadsContext = createContext<FeedViewReads | undefined>(undefined);

export const FeedViewReadsProvider = FeedViewReadsContext.Provider;

export function useViewedCard(key: string): (element: Element | null) => (() => void) | undefined {
  const reads = useContext(FeedViewReadsContext);

  return useCallback(
    (element: Element | null) =>
      reads === undefined || element === null ? undefined : reads.watch(element, key),
    [reads, key],
  );
}

interface HeldViews {
  readonly keys: Map<Element, string>;
  readonly since: Map<string, number>;
  readonly told: Map<string, number | undefined>;
  readonly waiting: Set<Element>;
  observer: IntersectionObserver | undefined;
  ticker: ReturnType<typeof setInterval> | undefined;
}

function standsInView(entry: IntersectionObserverEntry): boolean {
  if (!entry.isIntersecting) return false;

  if (entry.intersectionRatio >= VIEW_SHARE) return true;
  const screen = entry.rootBounds?.height;

  return screen !== undefined && entry.intersectionRect.height >= screen * VIEW_SHARE;
}

function windowLooked(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

export function useFeedViewReads({
  root,
  shown,
  activityOf,
  onView,
}: {
  root: RefObject<HTMLElement | null>;
  shown: boolean;
  activityOf: (key: string) => number | undefined;
  onView: (key: string) => void;
}): FeedViewReads {
  const doors = useRef({ shown, activityOf, onView });
  doors.current = { shown, activityOf, onView };

  const state = useRef<HeldViews>({
    keys: new Map(),
    since: new Map(),
    told: new Map(),
    waiting: new Set(),
    observer: undefined,
    ticker: undefined,
  });

  useEffect(() => {
    const held = state.current;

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

    const observeWaiting = () => {
      if (held.waiting.size === 0) return;
      const watching = observer();

      for (const element of held.waiting) watching.observe(element);
      held.waiting.clear();
    };

    return {
      watch: (element, key) => {
        if (typeof IntersectionObserver === "undefined") return () => undefined;
        held.keys.set(element, key);

        if (held.observer === undefined && root.current === null) {
          held.waiting.add(element);
          queueMicrotask(observeWaiting);
        } else {
          observer().observe(element);
        }

        return () => {
          held.waiting.delete(element);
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
