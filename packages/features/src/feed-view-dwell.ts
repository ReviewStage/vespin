const VIEW_DWELL_MS = 1_000;

const VIEW_SHARE = 0.5;

export interface FeedViewDwell {
  readonly seen: (key: string, inView: boolean, now: number) => void;
  readonly restart: (now: number) => void;
  readonly viewed: (now: number, activityOf: (key: string) => number | undefined) => string[];
  readonly watching: () => boolean;
}

export function feedViewDwell(): FeedViewDwell {
  const since = new Map<string, number>();
  const told = new Map<string, number | undefined>();

  return {
    seen: (key, inView, now) => {
      if (inView) {
        if (!since.has(key)) since.set(key, now);

        return;
      }

      since.delete(key);
      told.delete(key);
    },
    restart: (now) => {
      for (const key of since.keys()) since.set(key, now);
    },
    viewed: (now, activityOf) =>
      [...since].flatMap(([key, at]) => {
        if (now - at < VIEW_DWELL_MS) return [];
        const activity = activityOf(key);

        if (told.has(key) && (activity ?? 0) <= (told.get(key) ?? 0)) return [];
        told.set(key, activity);

        return [key];
      }),
    watching: () => since.size > 0,
  };
}

export function standsInView(y: number, height: number, viewport: number): boolean {
  if (height <= 0) return false;
  const shown = Math.min(y + height, viewport) - Math.max(y, 0);

  return shown >= Math.min(height, viewport) * VIEW_SHARE;
}
