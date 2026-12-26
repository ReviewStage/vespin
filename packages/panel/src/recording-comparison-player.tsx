import {
  comparedRecordingMarks,
  RECORDING_COMPARISON_LABEL,
  type RecordingMark,
} from "@repo/features/recording-wire";
import { BeforeAfterPlayer, type BeforeAfterPlayerProps } from "@repo/ui";
import { useMemo } from "react";

export function RecordingComparisonPlayer({
  beforeLabel = RECORDING_COMPARISON_LABEL.BEFORE,
  afterLabel = RECORDING_COMPARISON_LABEL.AFTER,
  beforeMarks,
  afterMarks,
  ...player
}: Omit<BeforeAfterPlayerProps, "beforeLabel" | "afterLabel" | "marks"> & {
  beforeLabel?: string | undefined;
  afterLabel?: string | undefined;
  beforeMarks?: readonly RecordingMark[] | undefined;
  afterMarks?: readonly RecordingMark[] | undefined;
}): React.JSX.Element {
  const marks = useMemo(
    () => comparedRecordingMarks(beforeMarks, afterMarks),
    [beforeMarks, afterMarks],
  );

  return (
    <BeforeAfterPlayer
      {...player}
      beforeLabel={beforeLabel}
      afterLabel={afterLabel}
      marks={marks}
    />
  );
}
