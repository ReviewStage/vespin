import { atForeground, everyForeground, type ForegroundClock } from "@repo/runtime/effect";

const KEEP_EVERY_MS = 60_000;

const COUNT_EVERY_MS = 5 * 60_000;

interface FootprintWatch {
  readonly clock: ForegroundClock;
  readonly read: () => number | null;
  readonly keep: (megabytes: number) => void;
  readonly count: (megabytes: number) => void;
}

export function watchFootprint({ clock, read, keep, count }: FootprintWatch): () => void {
  const hand = (to: (megabytes: number) => void) => () => {
    const megabytes = read();

    if (megabytes !== null) to(megabytes);
  };

  const keepNow = hand(keep);
  const countNow = hand(count);

  const stopFirst = atForeground(clock, clock.now(), () => {
    keepNow();
    countNow();
  });

  const stopKeeping = everyForeground(clock, KEEP_EVERY_MS, keepNow);
  const stopCounting = everyForeground(clock, COUNT_EVERY_MS, countNow);

  return () => {
    stopFirst();
    stopKeeping();
    stopCounting();
  };
}
