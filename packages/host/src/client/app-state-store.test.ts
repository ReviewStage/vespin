import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { sessionReplayBootstrap } from "../app-state.js";
import { testAppState } from "../testing/app-state.js";

it("a device that does not share usage data never records, nor one whose settings are not read yet", () => {
  const app = testAppState();
  app.update({ sessionReplay: { permitted: true, accountId: "person", halted: false } });

  assert.equal(sessionReplayBootstrap(app.snapshot(), false).permitted, false);
  assert.equal(sessionReplayBootstrap(app.snapshot(), undefined).permitted, false);
});
