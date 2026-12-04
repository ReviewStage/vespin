import { LATE_CATCH } from "./maintenance-bounds.js";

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

export function lateAmong(dueTimes: Iterable<number>, now: number): number {
  let late = 0;

  for (const due of dueTimes) {
    if (now - due > LATE_CATCH.GRACE_MS) late += 1;
  }

  return late;
}
