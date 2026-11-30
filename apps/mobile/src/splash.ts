// splash.ts -- the launch splash, held over the app from its first module until its screens first drew, the Inbox's first read among them where the launch lands on it, for at most a second past them, and let go then.

import { atForeground, foregroundAfter } from "@repo/runtime/effect";
import { hide, preventAutoHideAsync, setOptions } from "expo-splash-screen";
import { useSyncExternalStore } from "react";
import { LAUNCH_PHASE, noteLaunchPhase } from "./launch-phases.js";
import { foregroundClock } from "./launch-state.js";

/** How long the splash takes to fade into the first screen. */
const SPLASH_FADE_MS = 200;

/**
 * The longest the list a launch lands on holds the splash past the screens'
 * first frame, of the app's time in front: its kept rows draw well within
 * it, and should their read wait on anything, the splash comes down over
 * whatever the list draws by then, its reading state at worst, so no launch
 * ever sits on it.
 */
const LANDING_HOLD_MS = 1_000;

/** Whether the splash has been let go this launch. */
let released = false;

/** Whether the screens have first drawn, a frame since their first commit. */
let screensDrawn = false;

/** Whether the list the launch lands on holds the splash until its first read is drawn (`holdSplashForLanding`). */
let landingHeld = false;

/** Stops the bound on the landing list's hold; nothing before the bound is set. */
let stopLandingBound: () => void = () => undefined;

/** Those told when the splash is let go. */
const releaseHeard = new Set<() => void>();

/** Says on the console that the splash could not be held, so the launch falls back to expo-router's own hide. */
function saidOnConsole(cause: Error): void {
  console.error("The splash could not be held.", cause);
}

/**
 * Holds the native splash past expo-router's own hide, which comes a frame
 * after its navigation is ready, long before the screens first draw. Note
 * that it's called once, as the root module loads, and that nothing but the
 * screens lets it go, with no deadline: the screens mount as soon as the
 * host has read the account from the Keychain, and a host that cannot start
 * draws its failure in their place (`HostProvider`), so the splash always
 * comes down over something drawn.
 */
export function holdSplash(): void {
  setOptions({ fade: true, duration: SPLASH_FADE_MS });
  preventAutoHideAsync().catch(saidOnConsole);
}

/** Lets the splash go, fading into whatever stands under it, noted as the launch's screens drawn; a second call does nothing. */
export function releaseSplash(): void {
  if (released) return;
  released = true;
  stopLandingBound();
  noteLaunchPhase(LAUNCH_PHASE.SCREENS);
  hide();

  for (const heard of releaseHeard) heard();
}

/** Lets the splash go once the screens have drawn and no landing list holds it. */
function releaseWhenFree(): void {
  if (screensDrawn && !landingHeld) releaseSplash();
}

/** Hears the splash let go. */
function hearRelease(heard: () => void): () => void {
  releaseHeard.add(heard);

  return () => releaseHeard.delete(heard);
}

/**
 * Whether the splash has been let go this launch, so work nobody waits on,
 * such as the Spotlight index or the share sheet's snapshot, starts once the
 * first screen stands rather than holding it.
 */
export function useSplashReleased(): boolean {
  return useSyncExternalStore(hearRelease, () => released);
}

/**
 * Lets the splash go a frame after the screens first mount, so their SwiftUI
 * views have laid out under the fade, unless the list the launch lands on
 * still holds it for its first read (`holdSplashForLanding`), and then once
 * the list lets it go or `LANDING_HOLD_MS` of the app's time in front has
 * passed, whichever comes first.
 */
export function releaseSplashAfterFrame(): () => void {
  const frame = requestAnimationFrame(() => {
    screensDrawn = true;

    if (landingHeld) {
      stopLandingBound = atForeground(
        foregroundClock,
        foregroundAfter(foregroundClock.now(), LANDING_HOLD_MS),
        releaseSplash,
      );
    }

    releaseWhenFree();
  });

  return () => cancelAnimationFrame(frame);
}

/**
 * Holds the splash past the screens' first frame until the list the launch
 * lands on has drawn its first read (`releaseSplashForLanding`), so a launch
 * onto the Inbox comes down on its kept rows rather than on its reading
 * state, for at most `LANDING_HOLD_MS` past that frame; nothing once the
 * splash is gone. Note that it's taken in the commit the screens first mount
 * in, before their frame lets the splash go.
 */
export function holdSplashForLanding(): void {
  if (!released) landingHeld = true;
}

/**
 * Says that the list the launch landed on drew its first read, or that it no
 * longer stands, a guard's screen or a failure in its place, so the splash
 * goes a frame later, what stands laid out under the fade; nothing where no
 * list held it.
 */
export function releaseSplashForLanding(): void {
  if (!landingHeld) return;
  landingHeld = false;
  requestAnimationFrame(releaseWhenFree);
}
