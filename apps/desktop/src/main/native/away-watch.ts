import { Effect, type Scope } from "effect";
import { BrowserWindow, powerMonitor } from "electron";

interface AwayReading {
  readonly windowFocused: boolean;
  readonly screenLocked: boolean;
  readonly idleMs: number;
}

export interface AwayWatch {
  readonly read: () => AwayReading;
}

const MS_PER_SECOND = 1000;

export const awayWatch = /* @__PURE__ */ Effect.fn("desktop/awayWatch")(function* (
  onWake: () => void,
): Effect.fn.Return<AwayWatch, never, Scope.Scope> {
  let screenLocked = false;

  const locked = () => {
    screenLocked = true;
  };

  const unlocked = () => {
    screenLocked = false;
    onWake();
  };

  yield* Effect.acquireRelease(
    Effect.sync(() => {
      powerMonitor.on("lock-screen", locked);
      powerMonitor.on("unlock-screen", unlocked);
      powerMonitor.on("resume", onWake);
    }),
    () =>
      Effect.sync(() => {
        powerMonitor.removeListener("lock-screen", locked);
        powerMonitor.removeListener("unlock-screen", unlocked);
        powerMonitor.removeListener("resume", onWake);
      }),
  );

  return {
    read: () => ({
      windowFocused: BrowserWindow.getFocusedWindow() !== null,
      screenLocked,
      idleMs: powerMonitor.getSystemIdleTime() * MS_PER_SECOND,
    }),
  };
});
