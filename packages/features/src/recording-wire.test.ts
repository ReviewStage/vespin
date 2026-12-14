import { describe, expect, it } from "vitest";
import { pairRecordingMarks, RECORDING_MARK_KIND, type RecordingMark } from "./recording-wire.js";

describe("pairRecordingMarks", () => {
  it("pairs steps by text and preserves each side's note and timestamp", () => {
    const before: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open expired invite link" },
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 1_200,
        text: "Click Accept invite",
        note: "This invite has expired",
      },
    ];

    const after: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open expired invite link" },
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 1_100,
        text: "Click Accept invite",
        note: "Hunter Park joined Acme",
      },
    ];

    const paired = pairRecordingMarks(before, after);

    expect(paired.chapters).toEqual([{ index: 0, text: "Open invite", timeMs: 0 }]);
    expect(paired.steps).toEqual([
      {
        index: 0,
        text: "Open expired invite link",
        timeMs: 0,
        beforeTimeMs: 0,
        afterTimeMs: 0,
        beforeNote: undefined,
        afterNote: undefined,
      },
      {
        index: 1,
        text: "Click Accept invite",
        timeMs: 1_100,
        beforeTimeMs: 1_200,
        afterTimeMs: 1_100,
        beforeNote: "This invite has expired",
        afterNote: "Hunter Park joined Acme",
      },
    ]);
    expect(paired.groups).toHaveLength(1);
    expect(paired.groups[0]?.steps).toHaveLength(2);
  });

  it("aligns unmatched steps by order between anchors and keeps extra steps", () => {
    const before: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open page" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 800, text: "Click Save", note: "Shows 500 banner" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 1_600, text: "Reload page" },
    ];

    const after: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open page" },
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 700,
        text: "Click Save changes",
        note: "Saved toast appears",
      },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 1_500, text: "Reload page" },
      {
        kind: RECORDING_MARK_KIND.STEP,
        timeMs: 2_300,
        text: "Verify persisted value",
        note: "Shows updated title",
      },
    ];

    const paired = pairRecordingMarks(before, after);

    expect(paired.steps).toEqual([
      {
        index: 0,
        text: "Open page",
        timeMs: 0,
        beforeTimeMs: 0,
        afterTimeMs: 0,
        beforeNote: undefined,
        afterNote: undefined,
      },
      {
        index: 1,
        text: "Click Save changes",
        timeMs: 700,
        beforeTimeMs: 800,
        afterTimeMs: 700,
        beforeNote: "Shows 500 banner",
        afterNote: "Saved toast appears",
      },
      {
        index: 2,
        text: "Reload page",
        timeMs: 1_500,
        beforeTimeMs: 1_600,
        afterTimeMs: 1_500,
        beforeNote: undefined,
        afterNote: undefined,
      },
      {
        index: 3,
        text: "Verify persisted value",
        timeMs: 2_300,
        beforeTimeMs: undefined,
        afterTimeMs: 2_300,
        beforeNote: undefined,
        afterNote: "Shows updated title",
      },
    ]);
  });

  it("falls back to before chapters when after has no chapters", () => {
    const before: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Setup" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 200, text: "Open form" },
    ];

    const after: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 250, text: "Open form" },
    ];

    const paired = pairRecordingMarks(before, after);

    expect(paired.chapters).toEqual([{ index: 0, text: "Setup", timeMs: 0 }]);
    expect(paired.groups[0]?.chapter?.text).toBe("Setup");
    expect(paired.groups[0]?.steps).toHaveLength(1);
  });

  it("preserves text alignment when an inserted step shifts a matching step", () => {
    const before: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 1_000, text: "Save" },
    ];

    const after: readonly RecordingMark[] = [
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 600, text: "Inspect" },
      { kind: RECORDING_MARK_KIND.STEP, timeMs: 1_400, text: "Save" },
    ];

    const paired = pairRecordingMarks(before, after);

    expect(paired.steps).toEqual([
      {
        index: 0,
        text: "Open",
        timeMs: 0,
        beforeTimeMs: 0,
        afterTimeMs: 0,
        beforeNote: undefined,
        afterNote: undefined,
      },
      {
        index: 1,
        text: "Inspect",
        timeMs: 600,
        beforeTimeMs: undefined,
        afterTimeMs: 600,
        beforeNote: undefined,
        afterNote: undefined,
      },
      {
        index: 2,
        text: "Save",
        timeMs: 1_400,
        beforeTimeMs: 1_000,
        afterTimeMs: 1_400,
        beforeNote: undefined,
        afterNote: undefined,
      },
    ]);
  });
});
