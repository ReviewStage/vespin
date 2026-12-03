import { atForeground, foregroundAfter } from "@repo/runtime/effect";
import { hide, preventAutoHideAsync, setOptions } from "expo-splash-screen";
import { LAUNCH_PHASE, noteLaunchPhase } from "./launch-phases.js";
import { foregroundClock } from "./launch-state.js";

const SPLASH_FADE_MS = 200;

const LANDING_HOLD_MS = 1_000;

let released = false;

let screensDrawn = false;

let landingHeld = false;

let stopLandingBound: () => void = () => undefined;

function saidOnConsole(cause: Error): void {
  console.error("The splash could not be held.", cause);
}

export function holdSplash(): void {
  setOptions({ fade: true, duration: SPLASH_FADE_MS });
  preventAutoHideAsync().catch(saidOnConsole);
}

export function releaseSplash(): void {
  if (released) return;
  released = true;
  stopLandingBound();
  noteLaunchPhase(LAUNCH_PHASE.SCREENS);
  hide();
}

function releaseWhenFree(): void {
  if (screensDrawn && !landingHeld) releaseSplash();
}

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

export function holdSplashForLanding(): void {
  if (!released) landingHeld = true;
}

export function releaseSplashForLanding(): void {
  if (!landingHeld) return;
  landingHeld = false;
  requestAnimationFrame(releaseWhenFree);
}
