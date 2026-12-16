import vm from "node:vm";
import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import { describe, expect, it } from "vitest";
import { RECORDER_SOURCE } from "./browser/sandbox-recorder.js";
import {
  type CompressedRecordingTimeline,
  compressRecordingTimeline,
  mapCompressedTimeMs,
  mapSourceTimeMs,
  RECORDING_COMPRESSION,
  RECORDING_TIMELINE_SOURCE,
  remapRecordingMarks,
  remapRecordingNavigations,
} from "./recording-timeline.js";

describe("recording timeline compression", () => {
  it("keeps the full recording at 1x when there are no idle gaps", () => {
    const timeline = compressRecordingTimeline(6_000, [500, 2_000, 3_500, 5_000]);

    expect(timeline.sourceDurationMs).toBe(6_000);
    expect(timeline.compressedDurationMs).toBe(6_000);
    expect(timeline.segments).toEqual([
      {
        sourceStartMs: 0,
        sourceEndMs: 6_000,
        compressedStartMs: 0,
        compressedEndMs: 6_000,
        speed: RECORDING_COMPRESSION.NORMAL_SPEED,
      },
    ]);
  });

  it("keeps idle gaps of 1s or less at 1x", () => {
    const timeline = compressRecordingTimeline(6_000, [500, 3_300, 5_500]);

    expect(timeline.compressedDurationMs).toBe(6_000);
    expect(timeline.segments).toEqual([
      {
        sourceStartMs: 0,
        sourceEndMs: 6_000,
        compressedStartMs: 0,
        compressedEndMs: 6_000,
        speed: RECORDING_COMPRESSION.NORMAL_SPEED,
      },
    ]);
  });

  it("keeps 0.5s before and 1.3s after each action at 1x and compresses a 5s gap at 4x", () => {
    const timeline = compressRecordingTimeline(9_500, [1_000, 7_800]);

    expect(timeline.segments).toEqual([
      {
        sourceStartMs: 0,
        sourceEndMs: 2_300,
        compressedStartMs: 0,
        compressedEndMs: 2_300,
        speed: RECORDING_COMPRESSION.NORMAL_SPEED,
      },
      {
        sourceStartMs: 2_300,
        sourceEndMs: 7_300,
        compressedStartMs: 2_300,
        compressedEndMs: 3_550,
        speed: RECORDING_COMPRESSION.FAST_SPEED,
      },
      {
        sourceStartMs: 7_300,
        sourceEndMs: 9_500,
        compressedStartMs: 3_550,
        compressedEndMs: 5_750,
        speed: RECORDING_COMPRESSION.NORMAL_SPEED,
      },
    ]);
    expect(timeline.compressedDurationMs).toBe(5_750);
  });

  it("compresses gaps over 20s at 8x and keeps exactly 20s gaps at 4x", () => {
    const atTwenty = compressRecordingTimeline(23_600, [500, 22_300]);

    expect(atTwenty.segments[1]).toEqual({
      sourceStartMs: 1_800,
      sourceEndMs: 21_800,
      compressedStartMs: 1_800,
      compressedEndMs: 6_800,
      speed: RECORDING_COMPRESSION.FAST_SPEED,
    });

    const thirtySecondGap = compressRecordingTimeline(33_600, [500, 32_300]);

    expect(thirtySecondGap.segments).toEqual([
      {
        sourceStartMs: 0,
        sourceEndMs: 1_800,
        compressedStartMs: 0,
        compressedEndMs: 1_800,
        speed: RECORDING_COMPRESSION.NORMAL_SPEED,
      },
      {
        sourceStartMs: 1_800,
        sourceEndMs: 31_800,
        compressedStartMs: 1_800,
        compressedEndMs: 5_550,
        speed: RECORDING_COMPRESSION.TURBO_SPEED,
      },
      {
        sourceStartMs: 31_800,
        sourceEndMs: 33_600,
        compressedStartMs: 5_550,
        compressedEndMs: 7_350,
        speed: RECORDING_COMPRESSION.NORMAL_SPEED,
      },
    ]);
    expect(thirtySecondGap.compressedDurationMs).toBe(7_350);
  });

  it("remaps chapter and step marks across 1x, 4x, and 8x segments with monotonic timestamps", () => {
    const timeline = compressRecordingTimeline(45_000, [1_000, 8_000, 42_000]);

    const marks: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 42_000, text: "Finish" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 2_300, text: "Gap start boundary" },
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 4_300,
        text: "Mid 4x gap",
        note: "Inside fast segment",
      },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 7_500, text: "Gap end boundary" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 25_300, text: "Mid 8x gap" },
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 1_000, text: "Start" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 60_000, text: "Past end" },
    ];

    const remapped = remapRecordingMarks(marks, timeline);

    expect(remapped).toEqual([
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 1_000, text: "Start" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 2_300, text: "Gap start boundary" },
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 2_800,
        text: "Mid 4x gap",
        note: "Inside fast segment",
      },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 3_600, text: "Gap end boundary" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 7_400, text: "Mid 8x gap" },
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 9_925, text: "Finish" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 11_650, text: "Past end" },
    ]);

    for (let index = 1; index < remapped.length; index += 1) {
      expect(remapped[index]?.timeMs).toBeGreaterThanOrEqual(remapped[index - 1]?.timeMs ?? 0);
    }
  });

  it("remaps navigation timestamps onto compressed time", () => {
    const timeline = compressRecordingTimeline(10_000, [1_000, 8_000]);

    const navs = remapRecordingNavigations(
      [
        { timeMs: 0, url: "http://localhost:3000/" },
        { timeMs: 8_000, url: "http://localhost:3000/settings" },
      ],
      timeline,
    );

    expect(navs).toEqual([
      { timeMs: 0, url: "http://localhost:3000/" },
      { timeMs: 4_100, url: "http://localhost:3000/settings" },
    ]);
  });

  it("round-trips source and compressed timestamps monotonically", () => {
    const timeline = compressRecordingTimeline(45_000, [1_000, 8_000, 42_000]);
    let previousCompressed = -1;

    for (let sourceMs = 0; sourceMs <= timeline.sourceDurationMs; sourceMs += 250) {
      const compressedMs = mapSourceTimeMs(timeline, sourceMs);

      expect(compressedMs).toBeGreaterThanOrEqual(previousCompressed);
      expect(mapCompressedTimeMs(timeline, compressedMs)).toBeCloseTo(sourceMs, 6);
      previousCompressed = compressedMs;
    }

    expect(mapSourceTimeMs(timeline, -100)).toBe(0);
    expect(mapSourceTimeMs(timeline, 99_999)).toBe(timeline.compressedDurationMs);
    expect(mapCompressedTimeMs(timeline, -100)).toBe(0);
    expect(mapCompressedTimeMs(timeline, 99_999)).toBe(timeline.sourceDurationMs);
  });

  it("handles zero duration, empty activity lists, and unsorted or non-finite inputs", () => {
    const empty = compressRecordingTimeline(0, [1_000]);

    expect(empty).toEqual({ sourceDurationMs: 0, compressedDurationMs: 0, segments: [] });
    expect(mapSourceTimeMs(empty, 500)).toBe(0);
    expect(mapCompressedTimeMs(empty, 500)).toBe(0);

    expect(compressRecordingTimeline(800, []).compressedDurationMs).toBe(800);
    expect(compressRecordingTimeline(5_000, []).compressedDurationMs).toBe(1_250);
    expect(compressRecordingTimeline(30_000, []).compressedDurationMs).toBe(3_750);

    const messy = compressRecordingTimeline(10_000, [8_000, Number.NaN, 1_000, 1_000, 8_000]);
    const clean = compressRecordingTimeline(10_000, [1_000, 8_000]);

    expect(messy).toEqual(clean);
  });

  it("keeps the sandbox recorder script valid and identical to the TypeScript timeline math", () => {
    expect(() => new vm.Script(RECORDER_SOURCE)).not.toThrow();

    interface SandboxTimelineModule {
      readonly buildTimeline: (
        sourceDurationMs: number,
        activityTimesMs: readonly number[],
      ) => CompressedRecordingTimeline;
      readonly mapSourceMs: (timeline: CompressedRecordingTimeline, sourceTimeMs: number) => number;
      readonly mapCompressedMs: (
        timeline: CompressedRecordingTimeline,
        compressedTimeMs: number,
      ) => number;
    }

    const sandboxScript = new vm.Script(
      `${RECORDING_TIMELINE_SOURCE}\n({ buildTimeline, mapSourceMs, mapCompressedMs })`,
    );

    // SAFETY: The inline script returns the exact three functions declared in RECORDING_TIMELINE_SOURCE.
    const runtime = sandboxScript.runInNewContext({}) as SandboxTimelineModule;

    const cases: readonly (readonly [number, readonly number[]])[] = [
      [0, []],
      [6_000, [500, 2_000, 3_500, 5_000]],
      [9_500, [1_000, 7_800]],
      [45_000, [1_000, 8_000, 42_000]],
      [30_000, []],
    ];

    for (const [durationMs, activities] of cases) {
      const expected = compressRecordingTimeline(durationMs, activities);
      const actual = runtime.buildTimeline(durationMs, activities);

      expect(actual).toEqual(expected);

      for (const sampleMs of [0, 500, 2_300, 5_000, 25_000, durationMs]) {
        expect(runtime.mapSourceMs(actual, sampleMs)).toBe(mapSourceTimeMs(expected, sampleMs));
        expect(runtime.mapCompressedMs(actual, sampleMs)).toBe(
          mapCompressedTimeMs(expected, sampleMs),
        );
      }
    }
  });
});
