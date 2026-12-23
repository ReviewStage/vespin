import { RECORDING_MARK_KIND, type RecordingComparisonWire } from "@repo/features/recording-wire";
import { describe, expect, it } from "vitest";
import { recordingComparisonOf } from "./recording-comparison.js";

const BEFORE_URL = "data:video/webm;base64,GkXfow==";

const WIRE: RecordingComparisonWire = {
  beforeId: "before-recording",
  beforeLabel: "main",
  afterLabel: "this PR",
  beforeMarks: [{ kind: RECORDING_MARK_KIND.STEP, timeMs: 600, text: "Accept invite" }],
};

describe("recordingComparisonOf", () => {
  it("carries the labels and marks beside the before recording's address", () => {
    expect(recordingComparisonOf(WIRE, BEFORE_URL)).toEqual({
      beforeUrl: BEFORE_URL,
      beforeLabel: "main",
      afterLabel: "this PR",
      beforeMarks: [{ kind: RECORDING_MARK_KIND.STEP, timeMs: 600, text: "Accept invite" }],
    });
  });

  it("answers undefined until both the comparison and its before recording are there", () => {
    expect(recordingComparisonOf(undefined, BEFORE_URL)).toBeUndefined();
    expect(recordingComparisonOf(WIRE, undefined)).toBeUndefined();
  });
});
