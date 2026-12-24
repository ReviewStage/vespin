import { createStore, useCreateStore } from "@tanstack/react-store";
import { Clock, Duration, Effect, Schedule, Stream } from "effect";
import { type ReactNode, useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { forkEffect } from "../../ui-runtime.js";
import { streamInto } from "../../wait.js";
import { useKeptShown, whileKeptShown } from "../kept-pane/kept-pane.js";

const MINUTE_TICK = Duration.minutes(1);

const SECOND_MS = 1000;

const TENTH_MS = 100;

interface TickStore {
  readonly state: number | undefined;
  readonly subscribe: (heard: () => void) => { readonly unsubscribe: () => void };
}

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

function useTickWhileShown(store: TickStore): number | undefined {
  const shown = useKeptShown();
  const held = useRef(store.state);

  const subscribe = useCallback(
    (heard: () => void) => {
      const ticks = store.subscribe(() => {
        if (shown.now()) heard();
      });

      const unlisten = shown.listen(heard);

      return () => {
        ticks.unsubscribe();
        unlisten();
      };
    },
    [store, shown],
  );

  const read = useCallback(() => {
    if (shown.now()) held.current = store.state;
    else held.current ??= Date.now();

    return held.current;
  }, [store, shown]);

  return useSyncExternalStore(subscribe, read, read);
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
  return useTickWhileShown(minuteStore) ?? Date.now();
}

function useBoundary(periodMs: number): number {
  const boundary = useCreateStore<number | undefined>(undefined);
  const shown = useKeptShown();
  useEffect(
    () =>
      whileKeptShown(shown, () =>
        forkEffect(onBoundaries(periodMs, (now) => boundary.setState(() => now))),
      ),
    [boundary, periodMs, shown],
  );

  return useTickWhileShown(boundary) ?? Date.now();
}

export function useSecond(): number {
  return useBoundary(SECOND_MS);
}

export function useTenth(): number {
  return useBoundary(TENTH_MS);
}
