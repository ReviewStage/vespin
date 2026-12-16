import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import { describe, expect, it } from "vitest";
import {
  activeNativeStepIndex,
  groupNativeRecordingMarks,
  nativeRecordingSteps,
} from "./video-marks-model.js";

const MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Send invite" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open team settings" },
  {
    kind: RECORDING_MARK_KIND.STEP,
    timeMs: 600,
    text: "Enter email and submit",
    note: "Shows pending badge",
  },
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 1_200, text: "Accept invite" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 1_200, text: "Click accept link" },
];

describe("video-marks-model", () => {
  it("groups steps under their chapters with continuous step indices", () => {
    const groups = groupNativeRecordingMarks(MARKS);

    expect(groups).toHaveLength(2);
    expect(groups[0]?.chapter?.text).toBe("Send invite");
    expect(groups[0]?.steps.map((entry) => entry.index)).toEqual([0, 1]);
    expect(groups[1]?.chapter?.text).toBe("Accept invite");
    expect(groups[1]?.steps.map((entry) => entry.index)).toEqual([2]);
  });

  it("tracks the active step index from playback time", () => {
    const steps = nativeRecordingSteps(MARKS);

    expect(activeNativeStepIndex(steps, 0)).toBe(0);
    expect(activeNativeStepIndex(steps, 599)).toBe(0);
    expect(activeNativeStepIndex(steps, 600)).toBe(1);
    expect(activeNativeStepIndex(steps, 1_500)).toBe(2);
  });
});
