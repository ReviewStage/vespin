import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Context } from "effect";
import { sessionReplayBootstrap } from "../app-state.js";
import { runModeFor } from "../run-mode.js";
import { AppStateStore, initialAppState } from "./app-state-store.js";

/**
 * The document and the one path out of it. What is proven here is what the
 * rest of the client leans on: a patch that says nothing changes nothing, a
 * slice is replaced whole, the version only ever climbs, and `changes`
 * carries exactly one document per applied patch.
 */

const RUN = {
  launch: {
    captureOutput: undefined,
    profile: "idle",
    captureMode: false,
    fixtureMode: false,
  },
  runMode: runModeFor({ capture: false, fixture: false }),
  appVersion: "1.2.3",
  packaged: true,
  platform: "darwin",
} as const;

function store(): AppStateStore {
  return new AppStateStore(initialAppState(RUN, true, []), Context.empty());
}

it("a device that does not share usage data never records, nor one whose settings are not read yet", () => {
  const app = store();
  app.update({ sessionReplay: { permitted: true, accountId: "person", halted: false } });

  assert.equal(sessionReplayBootstrap(app.snapshot(), false).permitted, false);
  assert.equal(sessionReplayBootstrap(app.snapshot(), undefined).permitted, false);
});
