import { Duration, Effect, Schedule } from "effect";

export function cappedExponential(first: Duration.Duration, longest: Duration.Duration) {
  return Schedule.exponential(first).pipe(
    Schedule.modifyDelay(({ duration }) => Effect.succeed(Duration.min(duration, longest))),
  );
}
