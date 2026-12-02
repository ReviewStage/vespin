// away-from-front.ts -- whether the app stands out of front since it came active this launch, where the system's own surfaces that read what the app left them, the share sheet over another app and Spotlight, may open.

import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

/**
 * Whether the app has come active this launch. Note that it's heard from
 * the module's first run, before any screen subscribes, so a launch woken
 * in the background, which never stood in front, never reads as away.
 */
let cameActive = AppState.currentState === "active";

AppState.addEventListener("change", (state) => {
  if (state === "active") cameActive = true;
});

/** Hears the app come to the front or leave it. */
function hearAppState(heard: () => void): () => void {
  const subscription = AppState.addEventListener("change", heard);

  return () => subscription.remove();
}

/** Whether the app stands out of front since it came active (`useAwayFromFront`). */
function awayFromFront(): boolean {
  return cameActive && AppState.currentState !== "active";
}

/**
 * Whether the app stands out of front since it came active this launch:
 * gone home or to another app, in the app switcher, or under a system
 * screen, where the share sheet may open over another app and Spotlight be
 * searched. Work only those read, such as the share sheet's snapshot and
 * the Spotlight index, stands while this holds, never in front. Note that
 * `inactive` counts, since going home passes through it before
 * `background`, so that work starts that much sooner before iOS suspends
 * the app.
 */
export function useAwayFromFront(): boolean {
  return useSyncExternalStore(hearAppState, awayFromFront);
}
