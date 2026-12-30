import { heldValue } from "@repo/ui-native/held-value";
import type { AppStates } from "./host/app-active.js";
import { hearLaunchPhases, LAUNCH_PHASE, launchPhaseNoted } from "./launch-phases.js";

export interface FollowedRead<T> {
  readonly read: () => T | undefined;
  readonly subscribe: (listener: () => void) => () => void;
  readonly refresh: () => void;
}

export function followedRead<T>(
  ask: () => Promise<T>,
  failed: (cause: unknown) => void,
  states: Pick<AppStates, "addEventListener">,
): FollowedRead<T> {
  const held = heldValue<T | undefined>(undefined);
  let followers = 0;
  let stopFollowing: () => void = () => undefined;

  const refresh = () => {
    ask().then(held.set, failed);
  };

  const follow = () => {
    let subscription: ReturnType<AppStates["addEventListener"]> | undefined;

    const start = () => {
      if (subscription !== undefined || !launchPhaseNoted(LAUNCH_PHASE.FIRST_FRAME)) return;

      subscription = states.addEventListener("change", (state) => {
        if (state === "active") refresh();
      });
      refresh();
    };

    const stopPhases = hearLaunchPhases(start);
    start();

    return () => {
      stopPhases();
      subscription?.remove();
    };
  };

  const subscribe = (listener: () => void) => {
    const stop = held.subscribe(listener);
    followers += 1;

    if (followers === 1) stopFollowing = follow();

    return () => {
      stop();
      followers -= 1;

      if (followers === 0) stopFollowing();
    };
  };

  return { read: held.read, subscribe, refresh };
}
