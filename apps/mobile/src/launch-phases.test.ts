import { expect, it } from "vitest";
import { LAUNCH_PHASE, launchDrawn, noteLaunchPhase } from "./launch-phases.js";

it("counts a launch that lands off the Inbox as drawn once its front screen drew its rows", () => {
  noteLaunchPhase(LAUNCH_PHASE.GATE_OPEN);
  noteLaunchPhase(LAUNCH_PHASE.ROWS_DRAWN);

  expect(launchDrawn()).toBe(true);
});
