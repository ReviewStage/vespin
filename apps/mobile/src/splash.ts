import { hide, preventAutoHideAsync, setOptions } from "expo-splash-screen";
import { useCallback, useLayoutEffect, useRef } from "react";
import { LAUNCH_PHASE, noteLaunchPhase } from "./launch-phases.js";

const SPLASH_FADE_MS = 200;

const SPLASH_KEPT_MOST_MS = 3000;

let released = false;

let keeping = 0;

let stood = false;

function saidOnConsole(cause: Error): void {
  console.error("The splash could not be held.", cause);
}

function keptNothing(): void {}

function releaseIfFree(): void {
  if (keeping === 0) releaseSplash();
}

function keepSplash(): () => void {
  if (released) return keptNothing;
  keeping += 1;
  console.error(`G09 ${performance.now().toFixed(1)} keep keeping=${keeping}`);
  let kept = true;

  return () => {
    if (!kept) return;
    kept = false;
    keeping -= 1;
    console.error(`G09 ${performance.now().toFixed(1)} letGo keeping=${keeping} stood=${stood}`);

    if (stood) requestAnimationFrame(releaseIfFree);
  };
}

export function holdSplash(): void {
  setOptions({ fade: true, duration: SPLASH_FADE_MS });
  preventAutoHideAsync().catch(saidOnConsole);
}

export function releaseSplash(): void {
  if (released) return;
  released = true;
  console.error(`G09 ${performance.now().toFixed(1)} splashHide keeping=${keeping}`);
  noteLaunchPhase(LAUNCH_PHASE.SCREENS);
  hide();
}

export function releaseSplashAfterFrame(): () => void {
  stood = true;
  console.error(`G09 ${performance.now().toFixed(1)} splashAfterFrame keeping=${keeping}`);
  const frame = requestAnimationFrame(releaseIfFree);
  const most = setTimeout(releaseSplash, SPLASH_KEPT_MOST_MS);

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
