import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";

export type NativeRecordingChapter = Extract<
  RecordingMark,
  { readonly kind: typeof RECORDING_MARK_KIND.CHAPTER }
>;

export type NativeRecordingStep = Extract<
  RecordingMark,
  { readonly kind: typeof RECORDING_MARK_KIND.STEP }
>;

export interface IndexedNativeStep {
  readonly index: number;
  readonly step: NativeRecordingStep;
}

export interface NativeRecordingGroup {
  readonly key: string;
  readonly chapter: NativeRecordingChapter | undefined;
  readonly steps: readonly IndexedNativeStep[];
}

export function nativeRecordingSteps(
  marks: readonly RecordingMark[],
): readonly NativeRecordingStep[] {
  return marks.filter(
    (mark): mark is NativeRecordingStep => mark.kind === RECORDING_MARK_KIND.STEP,
  );
}

export function groupNativeRecordingMarks(
  marks: readonly RecordingMark[],
): readonly NativeRecordingGroup[] {
  const groups: NativeRecordingGroup[] = [];

  let current:
    | {
        readonly key: string;
        readonly chapter: NativeRecordingChapter | undefined;
        readonly steps: IndexedNativeStep[];
      }
    | undefined;

  let stepIndex = 0;

  for (const [markIndex, mark] of marks.entries()) {
    if (mark.kind === RECORDING_MARK_KIND.CHAPTER) {
      current = {
        key: `chapter-${String(markIndex)}-${mark.text}`,
        chapter: mark,
        steps: [],
      };
      groups.push(current);
      continue;
    }

    if (current === undefined) {
      current = {
        key: "steps-leading",
        chapter: undefined,
        steps: [],
      };
      groups.push(current);
    }

    current.steps.push({ index: stepIndex, step: mark });
    stepIndex += 1;
  }

  return groups;
}

export function activeNativeStepIndex(
  steps: readonly NativeRecordingStep[],
  currentTimeMs: number,
): number {
  let active = -1;

  for (const [index, step] of steps.entries()) {
    if (step.timeMs <= currentTimeMs) active = index;
  }

  return active;
}
