import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { RECORDER_SOURCE } from "./browser/sandbox-recorder.js";
import { RECORDING_COMPRESSION, RECORDING_TIMELINE_SOURCE } from "./recording-timeline.js";

interface CompressedRecordingTimeline {
  readonly sourceDurationMs: number;
  readonly compressedDurationMs: number;
  readonly segments: readonly {
    readonly sourceStartMs: number;
    readonly sourceEndMs: number;
    readonly compressedStartMs: number;
    readonly compressedEndMs: number;
    readonly speed: number;
  }[];
}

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

// SAFETY: the script returns the three functions RECORDING_TIMELINE_SOURCE declares.
const { buildTimeline, mapSourceMs, mapCompressedMs } = new vm.Script(
  `${RECORDING_TIMELINE_SOURCE}\n({ buildTimeline, mapSourceMs, mapCompressedMs })`,
).runInNewContext({}) as SandboxTimelineModule;

describe("recording timeline compression", () => {
  it("keeps the full recording at 1x when there are no idle gaps", () => {
    const timeline = buildTimeline(6_000, [500, 2_000, 3_500, 5_000]);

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
    const timeline = buildTimeline(6_000, [500, 3_300, 5_500]);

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
    const timeline = buildTimeline(9_500, [1_000, 7_800]);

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
    const atTwenty = buildTimeline(23_600, [500, 22_300]);

    expect(atTwenty.segments[1]).toEqual({
      sourceStartMs: 1_800,
      sourceEndMs: 21_800,
      compressedStartMs: 1_800,
      compressedEndMs: 6_800,
      speed: RECORDING_COMPRESSION.FAST_SPEED,
    });

    const thirtySecondGap = buildTimeline(33_600, [500, 32_300]);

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

  it("maps marks across 1x, 4x, and 8x segments", () => {
    const timeline = buildTimeline(45_000, [1_000, 8_000, 42_000]);

    for (const [sourceMs, compressedMs] of [
      [1_000, 1_000],
      [2_300, 2_300],
      [4_300, 2_800],
      [7_500, 3_600],
      [25_300, 7_400],
      [42_000, 9_925],
      [60_000, 11_650],
    ] as const) {
      expect(mapSourceMs(timeline, sourceMs)).toBe(compressedMs);
    }
  });

  it("round-trips source and compressed timestamps monotonically", () => {
    const timeline = buildTimeline(45_000, [1_000, 8_000, 42_000]);
    let previousCompressed = -1;

    for (let sourceMs = 0; sourceMs <= timeline.sourceDurationMs; sourceMs += 250) {
      const compressedMs = mapSourceMs(timeline, sourceMs);

      expect(compressedMs).toBeGreaterThanOrEqual(previousCompressed);
      expect(mapCompressedMs(timeline, compressedMs)).toBeCloseTo(sourceMs, 6);
      previousCompressed = compressedMs;
    }

    expect(mapSourceMs(timeline, -100)).toBe(0);
    expect(mapSourceMs(timeline, 99_999)).toBe(timeline.compressedDurationMs);
    expect(mapCompressedMs(timeline, -100)).toBe(0);
    expect(mapCompressedMs(timeline, 99_999)).toBe(timeline.sourceDurationMs);
  });

  it("handles zero duration, empty activity lists, and unsorted or non-finite inputs", () => {
    const empty = buildTimeline(0, [1_000]);

    expect(empty).toEqual({ sourceDurationMs: 0, compressedDurationMs: 0, segments: [] });
    expect(mapSourceMs(empty, 500)).toBe(0);
    expect(mapCompressedMs(empty, 500)).toBe(0);

    expect(buildTimeline(800, []).compressedDurationMs).toBe(800);
    expect(buildTimeline(5_000, []).compressedDurationMs).toBe(1_250);
    expect(buildTimeline(30_000, []).compressedDurationMs).toBe(3_750);

    const messy = buildTimeline(10_000, [8_000, Number.NaN, 1_000, 1_000, 8_000]);
    const clean = buildTimeline(10_000, [1_000, 8_000]);

    expect(messy).toEqual(clean);
  });

  it("keeps the sandbox recorder script valid", () => {
    expect(() => new vm.Script(RECORDER_SOURCE)).not.toThrow();
  });
});
