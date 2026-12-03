import { LATE_CATCH } from "./maintenance-bounds.js";

/**
 * A late catch is the shadow signal of the move from the minute sweep to
 * events and per-item timers: an item whose path should already have handled
 * it before the sweep did. A job with a due time per item (a lease, a wait's
 * reset, a presence window) adds the late ones it acted on; a job with none
 * (an age-based cleanup) adds nothing, and its log line counts what it acted
 * on instead.
 */
export interface LateCatches {
  readonly add: (count: number) => void;
  readonly count: () => number;
}

export function lateCatches(): LateCatches {
  let total = 0;

  return {
    add: (count) => {
      total += count;
    },
    count: () => total,
  };
}

/** How many of the due times, in epoch milliseconds, passed more than the grace before `now`. */
export function lateAmong(dueTimes: Iterable<number>, now: number): number {
  let late = 0;

  for (const due of dueTimes) {
    if (now - due > LATE_CATCH.GRACE_MS) late += 1;
  }

  return late;
}
