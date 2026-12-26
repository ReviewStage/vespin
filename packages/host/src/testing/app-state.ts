import { Context } from "effect";
import { AppStateStore, initialAppState } from "../client/app-state-store.js";
import { runModeFor } from "../run-mode.js";

export const TEST_RUN = {
  launch: { profile: "idle", captureMode: false, fixtureMode: false },
  runMode: runModeFor({ capture: false, fixture: false }),
  appVersion: "1.2.3",
  packaged: true,
  platform: "darwin",
} as const;

export function testAppState(): AppStateStore {
  return new AppStateStore(initialAppState(TEST_RUN, true, []), Context.empty());
}
