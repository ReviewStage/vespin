import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LAUNCH_PHASE,
  launchPhaseReached,
  launchStages,
  type NativeLaunchTimes,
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

describe("the launch's stages", () => {
  const BUNDLE_RAN_AT = 50_000;
  const COLD = { preMainMs: 200, mainAt: 49_500, finishedLaunchingAt: 49_900 } as const;
  const PRE_MAIN = { name: "preMain", from: -700, to: -500 } as const;
  const NATIVE_INIT = { name: "nativeInit", from: -500, to: -100 } as const;
  const JS_LOAD = { name: "jsLoad", from: -100, to: 0 } as const;
  const JS_EVAL = { name: "jsEval", from: 0, to: 300 } as const;

  function bundleRan(startTime: number | null = BUNDLE_RAN_AT): void {
    vi.stubGlobal("performance", { now: () => 60_000, rnStartupTiming: { startTime } });
    noteLaunchPhaseAt(LAUNCH_PHASE.EVALUATED, 300);
  }

  const stagesOf = (times: NativeLaunchTimes) => launchStages({ launchTimes: () => times });

  afterEach(() => vi.unstubAllGlobals());

  it("meet end to end on a cold launch", () => {
    bundleRan();
    expect(stagesOf(COLD)).toEqual([PRE_MAIN, NATIVE_INIT, JS_LOAD, JS_EVAL]);
  });

  it("leave out pre-main where iOS warmed the process, or the clock was set, before main", () => {
    bundleRan();

    for (const preMainMs of [20_000, 3_600_000, -3_600_000]) {
      expect(stagesOf({ ...COLD, preMainMs })).toEqual([NATIVE_INIT, JS_LOAD, JS_EVAL]);
    }
  });

  it("leave out only the stages a missing native time bounds", () => {
    const { preMainMs, mainAt, finishedLaunchingAt } = COLD;

    bundleRan();
    expect(stagesOf({ mainAt, finishedLaunchingAt })).toEqual([NATIVE_INIT, JS_LOAD, JS_EVAL]);
    expect(stagesOf({ preMainMs, finishedLaunchingAt })).toEqual([JS_LOAD, JS_EVAL]);
    expect(stagesOf({ preMainMs, mainAt })).toEqual([PRE_MAIN, JS_EVAL]);
    expect(stagesOf({})).toEqual([JS_EVAL]);
  });

  it("are the bundle's alone in an app built before it told its native times", () => {
    bundleRan();
    expect(launchStages({})).toEqual([JS_EVAL]);
  });

  it("leave out a stage whose ends are out of order", () => {
    bundleRan();
    expect(stagesOf({ ...COLD, finishedLaunchingAt: 49_400 })).toEqual([
      PRE_MAIN,
      { ...JS_LOAD, from: -600 },
      JS_EVAL,
    ]);
    expect(stagesOf({ ...COLD, finishedLaunchingAt: 50_010 })).toEqual([
      PRE_MAIN,
      { ...NATIVE_INIT, to: 10 },
      JS_EVAL,
    ]);
  });

  it("leave out the wait between a launch and a bundle reloaded long after it", () => {
    bundleRan(COLD.finishedLaunchingAt + 3_600_000);
    expect(stagesOf(COLD).map(({ name }) => name)).toEqual(["preMain", "nativeInit", "jsEval"]);
  });

  it("are none where React Native does not say when the bundle ran", () => {
    bundleRan(null);
    expect(stagesOf(COLD)).toEqual([]);
  });
});
