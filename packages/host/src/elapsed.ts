import { Clock, Duration, Effect } from "effect";

export function millisSince(began: bigint): Effect.Effect<number> {
  return Effect.map(Clock.monotonicTimeNanos, (now) =>
    Duration.toMillis(Duration.nanos(now - began)),
  );
}
