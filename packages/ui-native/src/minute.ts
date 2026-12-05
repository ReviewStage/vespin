import { useCallback, useSyncExternalStore } from "react";
import { AppState } from "react-native";

const MINUTE_MS = 60_000;

const PAST_TURN_MS = 250;

const STILL = (_listener: () => void) => () => undefined;

function minuteStore() {
  let now = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unwatch: (() => void) | undefined;
  const listeners = new Set<() => void>();

  const tick = () => {
    now = Date.now();
    timer = setTimeout(tick, MINUTE_MS - (now % MINUTE_MS));

    for (const listener of listeners) listener();
  };

  const start = () => {
    tick();

    const watched = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      clearTimeout(timer);
      tick();
    });

    unwatch = () => watched.remove();
  };

  const stop = () => {
    clearTimeout(timer);
    unwatch?.();
    timer = undefined;
    unwatch = undefined;
  };

  return {
    subscribe(listener: () => void) {
      if (listeners.size === 0) start();
      listeners.add(listener);

      return () => {
        listeners.delete(listener);

        if (listeners.size === 0) stop();
      };
    },
    read: () => now,
  };
}

const MINUTE = minuteStore();

export function useMinute(): number {
  return useSyncExternalStore(MINUTE.subscribe, MINUTE.read);
}

export function useMinuteWhile(reading: boolean): number {
  return useSyncExternalStore(reading ? MINUTE.subscribe : STILL, MINUTE.read);
}

function minutesSince(at: number): number {
  return Math.floor((Date.now() - at) / MINUTE_MS);
}

function ageTurns(at: number, listener: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const wait = () => {
    const next = at + (minutesSince(at) + 1) * MINUTE_MS + PAST_TURN_MS;
    timer = setTimeout(() => {
      listener();
      wait();
    }, next - Date.now());
  };

  wait();

  const watched = AppState.addEventListener("change", (state) => {
    if (state !== "active") return;
    clearTimeout(timer);
    listener();
    wait();
  });

  return () => {
    clearTimeout(timer);
    watched.remove();
  };
}

export function useAgeWhile(at: number | undefined, reading: boolean): number {
  const from = at ?? 0;
  const watching = reading && at !== undefined;

  const subscribe = useCallback(
    (listener: () => void) => (watching ? ageTurns(from, listener) : STILL(listener)),
    [from, watching],
  );

  const minutes = useSyncExternalStore(subscribe, () => minutesSince(from));

  return from + minutes * MINUTE_MS;
}

function dayOf(at: number): number {
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);

  return day.getTime();
}

export function useToday(): number {
  return useSyncExternalStore(MINUTE.subscribe, () => dayOf(MINUTE.read()));
}
