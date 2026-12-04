import { Effect } from "effect";
import { foregroundClockOver, type StoppingForegroundClock } from "../effect/foreground-clock.js";

export const testForegroundClock: Effect.Effect<StoppingForegroundClock> = Effect.clockWith(
  (clock) =>
    Effect.sync(() =>
      foregroundClockOver(() => Number(clock.monotonicTimeNanosUnsafe()) / 1_000_000, true),
    ),
);
