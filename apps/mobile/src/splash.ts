import { hide, preventAutoHideAsync, setOptions } from "expo-splash-screen";
import { LAUNCH_PHASE, noteLaunchPhase } from "./launch-phases.js";

const SPLASH_FADE_MS = 200;

let released = false;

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
  console.error(`G09 ${performance.now().toFixed(1)} splashHide`);
  noteLaunchPhase(LAUNCH_PHASE.SCREENS);
  hide();
}

export function releaseSplashAfterFrame(): () => void {
  console.error(`G09 ${performance.now().toFixed(1)} splashAfterFrame`);
  const frame = requestAnimationFrame(releaseSplash);

  return () => cancelAnimationFrame(frame);
}
