import { createStore, useCreateStore, useSelector } from "@tanstack/react-store";
import { Clock, Duration, Effect, Schedule, Stream } from "effect";
import { type ReactNode, useEffect } from "react";
import { forkEffect } from "../../ui-runtime.js";
import { streamInto } from "../../wait.js";

const MINUTE_TICK = Duration.minutes(1);

const SECOND_MS = 1000;

const minuteStore = createStore<number | undefined>(undefined);

const minuteTicking: Effect.Effect<void> = streamInto(
  Stream.fromEffectSchedule(Clock.currentTimeMillis, Schedule.spaced(MINUTE_TICK)),
  minuteStore,
);

function onBoundaries(periodMs: number, onTick: (now: number) => void): Effect.Effect<void> {
  return Effect.forever(
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      Effect.andThen(
        Effect.sync(() => onTick(now)),
        Effect.sleep(Duration.millis(periodMs - (now % periodMs))),
      ),
    ),
  );
}

export function TimeTicks({ children }: { readonly children?: ReactNode }): ReactNode {
  useEffect(() => {
    const stop = forkEffect(minuteTicking);

    return () => {
      stop();
      minuteStore.setState(() => undefined);
    };
  }, []);

  return children;
}

export function useMinute(): number {
  return useSelector(minuteStore) ?? Date.now();
}

export function useSecond(): number {
  const second = useCreateStore<number | undefined>(undefined);
  useEffect(
    () => forkEffect(onBoundaries(SECOND_MS, (now) => second.setState(() => now))),
    [second],
  );

  return useSelector(second) ?? Date.now();
}
