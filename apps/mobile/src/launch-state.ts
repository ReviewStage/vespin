import {
  type ForegroundClock,
  type ForegroundMillis,
  foregroundAfter,
  foregroundClockOver,
} from "@repo/runtime/effect";
import { AppState } from "react-native";
import { appStateCrumbs } from "./app-state-crumbs.js";
import { keepAppStateCrumb } from "./crash-reports.js";
import { sinceLaunch } from "./launch-phases.js";

let leftFront = AppState.currentState === "background";

const beganAway = leftFront;

let awayNow = leftFront;

let frontAt: number | undefined;

let activeAt = AppState.currentState === "active" ? sinceLaunch() : undefined;

const foreground = foregroundClockOver(() => performance.now(), !beganAway);

const frontBeforeBundle = beganAway ? 0 : (sinceLaunch() ?? 0);

const bundleRanAt = foreground.now();

const keepMove = appStateCrumbs(AppState.currentState, keepAppStateCrumb);

AppState.addEventListener("change", (state) => {
  if (state === "active") activeAt ??= sinceLaunch();

  if (state === "background") {
    leftFront = true;
    awayNow = true;
    foreground.away();
  } else if (state === "active" && awayNow) {
    awayNow = false;
    frontAt = sinceLaunch();
    foreground.back();
  }

  keepMove(state);
});

export const foregroundClock: ForegroundClock = foreground;

export function launchForegroundAfter(ms: number): ForegroundMillis {
  return foregroundAfter(bundleRanAt, Math.max(0, ms - frontBeforeBundle));
}

export function launchBeganAway(): boolean {
  return beganAway;
}

export function launchLeftFront(): boolean {
  return leftFront;
}

export function launchFrontAt(): number | undefined {
  return awayNow ? undefined : frontAt;
}

export function launchActiveAt(): number | undefined {
  return activeAt;
}
