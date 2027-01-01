import { expect, it } from "vitest";
import {
  LAUNCH_PHASE,
  launchPhaseReached,
  nativeLaunchMs,
  noteLaunchPhaseAt,
} from "./launch-phases.js";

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

it("times the native launch from the process's start, and not from a prewarm before the tap", () => {
  const startedAt = 1_800_000_000_000;

  expect(nativeLaunchMs(startedAt - 3_000, startedAt)).toBe(3_000);
  expect(nativeLaunchMs(startedAt - 20_000, startedAt)).toBeUndefined();
  expect(nativeLaunchMs(startedAt - 3_600_000, startedAt)).toBeUndefined();
});
