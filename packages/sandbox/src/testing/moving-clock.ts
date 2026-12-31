import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";

const STEP = Duration.millis(100);

const clockMoving = TestClock.adjust(STEP).pipe(
  Effect.andThen(TestClock.withLive(Effect.sleep(Duration.millis(1)))),
  Effect.forever,
);

export const overMovingClock = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.raceFirst(effect, clockMoving);
