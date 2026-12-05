import { hide, preventAutoHideAsync, setOptions } from "expo-splash-screen";
import { useCallback, useLayoutEffect, useRef } from "react";
import { launchFixtureProfile } from "./host/launch-arguments.js";
import { LAUNCH_PHASE, noteLaunchPhase, sinceLaunch } from "./launch-phases.js";

const SPLASH_FADE_MS = 200;

const SPLASH_KEPT_MOST_MS = 3000;

const SPLASH_WENT = {
  LANDED: "landed",
  CAPPED: "capped",
  FAILED: "failed",
} as const;

type SplashWent = (typeof SPLASH_WENT)[keyof typeof SPLASH_WENT];

const WENT_TOLD = launchFixtureProfile() !== undefined;

let released = false;

let keeping = 0;

let stood = false;

function saidOnConsole(cause: Error): void {
  console.error("The splash could not be held.", cause);
}

function tellWent(went: SplashWent): void {
  if (!WENT_TOLD) return;
  const ms = sinceLaunch();
  console.error(`Launch splash ${went} at ${ms === undefined ? "unknown" : Math.round(ms)} ms`);
}

function letSplashGo(went: SplashWent): void {
  if (released) return;
  released = true;
  tellWent(went);
  noteLaunchPhase(LAUNCH_PHASE.SCREENS);
  hide();
}

function releaseIfFree(): void {
  if (keeping === 0) letSplashGo(SPLASH_WENT.LANDED);
}

function releaseCapped(): void {
  letSplashGo(SPLASH_WENT.CAPPED);
}

function keptNothing(): void {}

function keepSplash(): () => void {
  if (released) return keptNothing;
  keeping += 1;
  let kept = true;

  return () => {
    if (!kept) return;
    kept = false;
    keeping -= 1;

    if (stood) requestAnimationFrame(releaseIfFree);
  };
}

export function holdSplash(): void {
  setOptions({ fade: true, duration: SPLASH_FADE_MS });
  preventAutoHideAsync().catch(saidOnConsole);
}

export function releaseSplash(): void {
  letSplashGo(SPLASH_WENT.FAILED);
}

export function releaseSplashAfterFrame(): () => void {
  stood = true;
  const frame = requestAnimationFrame(releaseIfFree);
  const most = setTimeout(releaseCapped, SPLASH_KEPT_MOST_MS);

  return () => {
    stood = false;
    cancelAnimationFrame(frame);
    clearTimeout(most);
  };
}

export function useSplashKept(): () => void {
  const letGo = useRef(keptNothing);

  useLayoutEffect(() => {
    const kept = keepSplash();
    letGo.current = kept;

    return kept;
  }, []);

  return useCallback(() => letGo.current(), []);
}
