// splash.ts -- the launch splash, held over the app from its first module until its screens first drew, the Inbox's first read among them where the launch lands on it, and let go then.

import { hide, preventAutoHideAsync, setOptions } from "expo-splash-screen";
import { useSyncExternalStore } from "react";
import { LAUNCH_PHASE, noteLaunchPhase } from "./launch-phases.js";

/** How long the splash takes to fade into the first screen. */
const SPLASH_FADE_MS = 200;

/** Whether the splash has been let go this launch. */
let released = false;

/** Whether the screens have first drawn, a frame since their first commit. */
let screensDrawn = false;

/** Whether the list the launch lands on holds the splash until its first read is drawn (`holdSplashForLanding`). */
let landingHeld = false;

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
 * still holds it for its first read (`holdSplashForLanding`).
 */
export function releaseSplashAfterFrame(): () => void {
  const frame = requestAnimationFrame(() => {
    screensDrawn = true;
    releaseWhenFree();
  });

  return () => cancelAnimationFrame(frame);
}

/**
 * Holds the splash past the screens' first frame until the list the launch
 * lands on has drawn its first read (`releaseSplashForLanding`), so a launch
 * onto the Inbox comes down on its kept rows rather than on its reading
 * state; nothing once the splash is gone. Note that it's taken in the
 * commit the screens first mount in, before their frame lets the splash go.
 */
export function holdSplashForLanding(): void {
  if (!released) landingHeld = true;
}

/**
 * Says that the list the launch landed on drew its first read, that the host
 * will read it none, or that it no longer stands, a guard's screen or a
 * failure in its place, so the splash goes a frame later, what stands laid
 * out under the fade; nothing where no list held it.
 */
export function releaseSplashForLanding(): void {
  if (!landingHeld) return;
  landingHeld = false;
  requestAnimationFrame(releaseWhenFree);
}
