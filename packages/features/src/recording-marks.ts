import { RECORDING_MARK_KIND } from "./recording-wire.js";

interface TimedRecordingMark {
  readonly kind: (typeof RECORDING_MARK_KIND)[keyof typeof RECORDING_MARK_KIND];
  readonly timeMs: number;
}

type ChapterOf<Mark> = Extract<Mark, { readonly kind: typeof RECORDING_MARK_KIND.CHAPTER }>;

type StepOf<Mark> = Extract<Mark, { readonly kind: typeof RECORDING_MARK_KIND.STEP }>;

export interface IndexedRecordingStep<Step> {
  readonly index: number;
  readonly step: Step;
}

export interface RecordingMarkGroup<Chapter, Step> {
  readonly key: string;
  readonly chapter: Chapter | undefined;
  readonly steps: readonly IndexedRecordingStep<Step>[];
}

function isRecordingChapter<Mark extends TimedRecordingMark>(mark: Mark): mark is ChapterOf<Mark> {
  return mark.kind === RECORDING_MARK_KIND.CHAPTER;
}

function isRecordingStep<Mark extends TimedRecordingMark>(mark: Mark): mark is StepOf<Mark> {
  return mark.kind === RECORDING_MARK_KIND.STEP;
}

export function recordingSteps<Mark extends TimedRecordingMark>(
  marks: readonly Mark[],
): readonly StepOf<Mark>[] {
  return marks.filter(isRecordingStep);
}

export function groupRecordingMarks<Mark extends TimedRecordingMark>(
  marks: readonly Mark[],
  chapterLabel: (chapter: ChapterOf<Mark>) => string,
): readonly RecordingMarkGroup<ChapterOf<Mark>, StepOf<Mark>>[] {
  const groups: RecordingMarkGroup<ChapterOf<Mark>, StepOf<Mark>>[] = [];

  let current:
    | {
        readonly key: string;
        readonly chapter: ChapterOf<Mark> | undefined;
        readonly steps: IndexedRecordingStep<StepOf<Mark>>[];
      }
    | undefined;

  let stepIndex = 0;

  for (const [markIndex, mark] of marks.entries()) {
    if (isRecordingChapter(mark)) {
      current = {
        key: `chapter-${String(markIndex)}-${chapterLabel(mark)}`,
        chapter: mark,
        steps: [],
      };
      groups.push(current);
      continue;
    }

    if (!isRecordingStep(mark)) continue;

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

export function activeStepIndex(
  steps: readonly { readonly timeMs: number }[],
  currentTimeMs: number,
): number {
  let active = -1;

  for (const [index, step] of steps.entries()) {
    if (step.timeMs <= currentTimeMs) active = index;
  }

  return active;
}
