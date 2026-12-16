import {
  RECORDING_MARK_KIND as WIRE_MARK_KIND,
  type RecordingMark as WireRecordingMark,
} from "@repo/features/recording-wire";
import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/ui";

export function toUiRecordingMarks(
  marks: readonly WireRecordingMark[] | undefined,
): readonly RecordingMark[] {
  if (marks === undefined || marks.length === 0) return [];

  return marks.map((mark) =>
    mark.kind === WIRE_MARK_KIND.CHAPTER
      ? { kind: RECORDING_MARK_KIND.CHAPTER, title: mark.text, timeMs: mark.timeMs }
      : { kind: RECORDING_MARK_KIND.STEP, text: mark.text, timeMs: mark.timeMs, note: mark.note },
  );
}
