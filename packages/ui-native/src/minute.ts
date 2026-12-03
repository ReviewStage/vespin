// minute.ts -- the minute an age is said from, moved on once a minute while the app stands in front, as the panel's `useMinute` moves the window's, the same minute held still for words no one hears, and the day it falls in.

import { useCallback, useSyncExternalStore } from "react";
import { AppState } from "react-native";

/** How often the age of a moment moves, in milliseconds: the finest unit it says. */
const MINUTE_MS = 60_000;

/** How far past an age's turn its reader moves, so a timer a hair early never says the minute before, as the native time's draw stands (`RowTime.swift`'s `AgeSchedule`). */
const PAST_TURN_MS = 250;

/** A store read by no one, whose minute stands as it was read. */
const STILL = (_listener: () => void) => () => undefined;

/**
 * The minute as one store every reader shares: read at once, then again at
 * each minute's boundary while anyone reads it, and at once when the app
 * comes back to the front, since iOS holds a background app's timers and a
 * row read on return would otherwise say its age as it stood when the app
 * left. Note that it sleeps to the boundary rather than a whole minute, so
 * every age moves on the same instant, and that the timer stops once no
 * one reads it.
 */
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

/** The time a row's age counts from, moved on once a minute and on the app's return to the front. */
export function useMinute(): number {
  return useSyncExternalStore(MINUTE.subscribe, MINUTE.read);
}

/**
 * The minute while `reading` holds, moved on as `useMinute` moves it, and
 * otherwise the minute as it stood, never drawing its reader again: for
 * words only a reader such as VoiceOver hears, such as a row's age in what
 * it is heard as, while the row's drawn time moves on natively (`rowTime`).
 */
export function useMinuteWhile(reading: boolean): number {
  return useSyncExternalStore(reading ? MINUTE.subscribe : STILL, MINUTE.read);
}

/** The whole minutes since `at`, the count a row's age is said in. */
function minutesSince(at: number): number {
  return Math.floor((Date.now() - at) / MINUTE_MS);
}

/**
 * Tells `listener` just past each whole minute after `at`, when the age said
 * from it turns, and at once when the app comes back to the front, until the
 * returned stop is called.
 */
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

/**
 * The moment a row's age is said from while `reading` holds, moved on just
 * past each whole minute after `at`, as the row's drawn time moves natively
 * (`rowTime`), and otherwise as it stood, never drawing its reader again: for
 * a row's age in what VoiceOver hears of it, so what it hears turns at the
 * instant the row's time does, rather than up to a minute later at the
 * clock's minute. It names the start of the age's minute, which says the
 * same age as the clock does.
 */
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

/** The start of the minute's day in the reader's own zone, the same through the day. */
function dayOf(at: number): number {
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);

  return day.getTime();
}

/**
 * The reader's day, by its first instant, moved on at midnight and on the
 * app's return to the front on a later day: for what changes only from one
 * day to the next, such as Remind me's Tomorrow, so its reader is drawn
 * again once a day rather than at every minute.
 */
export function useToday(): number {
  return useSyncExternalStore(MINUTE.subscribe, () => dayOf(MINUTE.read()));
}
