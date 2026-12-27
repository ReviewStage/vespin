import type { RecordingComparison } from "@repo/features/attachment-model";
import type { RecordingComparisonWire } from "@repo/features/recording-wire";

export function recordingComparisonOf(
  wire: RecordingComparisonWire | undefined,
  beforeUrl: string | undefined,
): RecordingComparison | undefined {
  if (wire === undefined || beforeUrl === undefined) return undefined;

  return {
    beforeUrl,
    beforeLabel: wire.beforeLabel,
    afterLabel: wire.afterLabel,
    beforeMarks: wire.beforeMarks,
  };
}
