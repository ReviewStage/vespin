import assert from "node:assert/strict";
import { it } from "vitest";
import { runModeFor } from "./run-mode.js";

it.each([false, true])("keeps no local copy outside a fixture launch (capture %s)", (capture) => {
  assert.equal(runModeFor({ capture, fixture: false, keptStore: true }).keepsLocalCopy, false);
});
