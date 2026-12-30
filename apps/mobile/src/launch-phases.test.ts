import { expect, it } from "vitest";
import { LAUNCH_PHASE, launchPhaseReached, noteLaunchPhaseAt } from "./launch-phases.js";

it("waits for the phase asked for, and for nothing once it is reached", async () => {
  const reached: string[] = [];
  const waiting = launchPhaseReached(LAUNCH_PHASE.FIRST_FRAME).then(() => reached.push("waiting"));

  noteLaunchPhaseAt(LAUNCH_PHASE.COMMITTED, 1);
  await Promise.resolve();
  expect(reached).toEqual([]);

  noteLaunchPhaseAt(LAUNCH_PHASE.FIRST_FRAME, undefined);
  await waiting;
  await launchPhaseReached(LAUNCH_PHASE.FIRST_FRAME);
  expect(reached).toEqual(["waiting"]);
});
