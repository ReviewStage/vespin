import { arrayReadingKnown, itemKind } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Schema } from "effect";

export const RECORDING_LIMITS = {
  MAX_SECONDS: 600,
  CAPTION_MAX_CHARS: 300,
  MARK_TEXT_MAX_CHARS: 40,
  MARK_NOTE_MAX_CHARS: 40,
  COMPARISON_LABEL_MAX_CHARS: 32,
  MAX_MARKS: 200,
} as const;

export const RECORDING_COMPARISON_LABEL = {
  BEFORE: "main",
  AFTER: "this PR",
} as const;

export const RECORDING_FAILURE = {
  NONE: "none",
  RUNNING: "running",
  EMPTY: "empty",
  ENCODER: "encoder",
  TOO_LARGE: "too-large",
  UNREACHABLE: "unreachable",
  SLOW: "slow",
} as const;

export type RecordingFailure = (typeof RECORDING_FAILURE)[keyof typeof RECORDING_FAILURE];

export const RECORDING_MARK_KIND = {
  CHAPTER: "chapter",
  STEP: "step",
} as const;

export const recordingCaptionSchema = describeWire(
  Schema.String.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(RECORDING_LIMITS.CAPTION_MAX_CHARS),
    Schema.isPattern(/^[^\r\n]*$/u),
  ),
  "What the recording shows, in one line, which the transcript shows under it.",
);

export const recordingMarkTextSchema = describeWire(
  Schema.String.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(RECORDING_LIMITS.MARK_TEXT_MAX_CHARS),
    Schema.isPattern(/^[^\r\n]*$/u),
  ),
  `Short one-line label for the chapter or step, at most ${RECORDING_LIMITS.MARK_TEXT_MAX_CHARS} characters.`,
);

export const recordingMarkNoteSchema = describeWire(
  Schema.String.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(RECORDING_LIMITS.MARK_NOTE_MAX_CHARS),
    Schema.isPattern(/^[^\r\n]*$/u),
  ),
  `Optional one-line note on what is on screen (step marks only), at most ${RECORDING_LIMITS.MARK_NOTE_MAX_CHARS} characters.`,
);

const recordingMarkTimeMsSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

export const recordingMarkInputSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(RECORDING_MARK_KIND.CHAPTER),
    text: recordingMarkTextSchema,
  }),
  Schema.Struct({
    kind: Schema.Literal(RECORDING_MARK_KIND.STEP),
    text: recordingMarkTextSchema,
    note: Schema.optionalKey(recordingMarkNoteSchema),
  }),
]);

export type RecordingMarkInput = typeof recordingMarkInputSchema.Type;

const recordingChapterMarkSchema = Schema.Struct({
  kind: Schema.Literal(RECORDING_MARK_KIND.CHAPTER),
  timeMs: recordingMarkTimeMsSchema,
  text: recordingMarkTextSchema,
});

const recordingStepMarkSchema = Schema.Struct({
  kind: Schema.Literal(RECORDING_MARK_KIND.STEP),
  timeMs: recordingMarkTimeMsSchema,
  text: recordingMarkTextSchema,
  note: Schema.optionalKey(recordingMarkNoteSchema),
});

export const recordingMarkSchema = Schema.Union([
  recordingChapterMarkSchema,
  recordingStepMarkSchema,
]);

export type RecordingMark = typeof recordingMarkSchema.Type;

export const recordingMarksSchema = Schema.Array(recordingMarkSchema).check(
  Schema.isMaxLength(RECORDING_LIMITS.MAX_MARKS),
);

const recordingMarkReadSchema = Schema.Union([
  Schema.Struct({
    kind: itemKind(Schema.Literal(RECORDING_MARK_KIND.CHAPTER)),
    timeMs: recordingMarkTimeMsSchema,
    text: recordingMarkTextSchema,
  }),
  Schema.Struct({
    kind: itemKind(Schema.Literal(RECORDING_MARK_KIND.STEP)),
    timeMs: recordingMarkTimeMsSchema,
    text: recordingMarkTextSchema,
    note: Schema.optionalKey(recordingMarkNoteSchema),
  }),
]);

export const recordingMarksReadSchema = arrayReadingKnown(recordingMarkReadSchema);

export const recordingComparisonLabelSchema = describeWire(
  Schema.String.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(RECORDING_LIMITS.COMPARISON_LABEL_MAX_CHARS),
    Schema.isPattern(/^[^\r\n]*$/u),
  ),
  `Short label for one side of a before/after recording pair (e.g. "main" or "this PR"), at most ${RECORDING_LIMITS.COMPARISON_LABEL_MAX_CHARS} characters.`,
);

export const recordingComparisonSchema = Schema.Struct({
  beforeId: Schema.String,
  beforeLabel: Schema.optionalKey(recordingComparisonLabelSchema),
  afterLabel: Schema.optionalKey(recordingComparisonLabelSchema),
  beforeMarks: Schema.optionalKey(recordingMarksReadSchema),
});

export type RecordingComparisonWire = typeof recordingComparisonSchema.Type;

export interface PairedRecordingStep {
  readonly index: number;
  readonly text: string;
  readonly timeMs: number;
  readonly beforeTimeMs: number | undefined;
  readonly afterTimeMs: number | undefined;
  readonly beforeNote: string | undefined;
  readonly afterNote: string | undefined;
}

export const RECORDING_COMPARISON_SIDE = {
  BEFORE: "before",
  AFTER: "after",
} as const;

export type RecordingComparisonSide =
  (typeof RECORDING_COMPARISON_SIDE)[keyof typeof RECORDING_COMPARISON_SIDE];

export const PAIRED_STEP_CELL_KIND = {
  NOTE: "note",
  NO_NOTE: "no-note",
  ABSENT: "absent",
} as const;

type PairedStepCellKind = (typeof PAIRED_STEP_CELL_KIND)[keyof typeof PAIRED_STEP_CELL_KIND];

const PAIRED_STEP_CELL_TEXT = {
  NO_NOTE: "—",
  ABSENT: {
    [RECORDING_COMPARISON_SIDE.BEFORE]: "Not in Before",
    [RECORDING_COMPARISON_SIDE.AFTER]: "Not in After",
  },
} as const;

export interface PairedStepCell {
  readonly kind: PairedStepCellKind;
  readonly text: string;
}

export function pairedStepCell(
  step: PairedRecordingStep,
  side: RecordingComparisonSide,
): PairedStepCell {
  const before = side === RECORDING_COMPARISON_SIDE.BEFORE;
  const timeMs = before ? step.beforeTimeMs : step.afterTimeMs;
  const note = before ? step.beforeNote : step.afterNote;

  if (timeMs === undefined) {
    return { kind: PAIRED_STEP_CELL_KIND.ABSENT, text: PAIRED_STEP_CELL_TEXT.ABSENT[side] };
  }

  if (note === undefined || note.trim().length === 0) {
    return { kind: PAIRED_STEP_CELL_KIND.NO_NOTE, text: PAIRED_STEP_CELL_TEXT.NO_NOTE };
  }

  return { kind: PAIRED_STEP_CELL_KIND.NOTE, text: note };
}

interface PairedRecordingChapter {
  readonly index: number;
  readonly text: string;
  readonly timeMs: number;
}

interface PairedRecordingGroup {
  readonly key: string;
  readonly chapter: PairedRecordingChapter | undefined;
  readonly steps: readonly PairedRecordingStep[];
}

export interface PairedRecordingMarks {
  readonly chapters: readonly PairedRecordingChapter[];
  readonly steps: readonly PairedRecordingStep[];
  readonly groups: readonly PairedRecordingGroup[];
}

export type ChapterMark = Extract<
  RecordingMark,
  { readonly kind: typeof RECORDING_MARK_KIND.CHAPTER }
>;

export type StepMark = Extract<RecordingMark, { readonly kind: typeof RECORDING_MARK_KIND.STEP }>;

function normalizedStepText(text: string): string {
  return text.replace(/\s+/gu, " ").trim().toLowerCase();
}

function lcsAnchors(
  before: readonly StepMark[],
  after: readonly StepMark[],
): readonly (readonly [number, number])[] {
  const rows = before.length;
  const cols = after.length;

  const table: number[][] = Array.from({ length: rows + 1 }, () =>
    Array.from({ length: cols + 1 }, () => 0),
  );

  for (let i = rows - 1; i >= 0; i -= 1) {
    const row = table[i];
    const nextRow = table[i + 1];
    const beforeStep = before[i];

    if (row === undefined || nextRow === undefined || beforeStep === undefined) continue;
    const beforeKey = normalizedStepText(beforeStep.text);

    for (let j = cols - 1; j >= 0; j -= 1) {
      const afterStep = after[j];

      if (afterStep === undefined) continue;

      if (beforeKey === normalizedStepText(afterStep.text)) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }

  const anchors: (readonly [number, number])[] = [];
  let i = 0;
  let j = 0;

  while (i < rows && j < cols) {
    const beforeStep = before[i];
    const afterStep = after[j];

    if (
      beforeStep !== undefined &&
      afterStep !== undefined &&
      normalizedStepText(beforeStep.text) === normalizedStepText(afterStep.text)
    ) {
      anchors.push([i, j]);
      i += 1;
      j += 1;
      continue;
    }

    const down = table[i + 1]?.[j] ?? 0;
    const right = table[i]?.[j + 1] ?? 0;

    if (down >= right) i += 1;
    else j += 1;
  }

  return anchors;
}

export function pairRecordingMarks(
  beforeMarks: readonly RecordingMark[],
  afterMarks: readonly RecordingMark[],
): PairedRecordingMarks {
  const orderedBefore = beforeMarks
    .slice(0, RECORDING_LIMITS.MAX_MARKS)
    .toSorted((left, right) => left.timeMs - right.timeMs);

  const orderedAfter = afterMarks
    .slice(0, RECORDING_LIMITS.MAX_MARKS)
    .toSorted((left, right) => left.timeMs - right.timeMs);

  const beforeChapters = orderedBefore.filter(
    (mark): mark is ChapterMark => mark.kind === RECORDING_MARK_KIND.CHAPTER,
  );

  const afterChapters = orderedAfter.filter(
    (mark): mark is ChapterMark => mark.kind === RECORDING_MARK_KIND.CHAPTER,
  );

  const sourceChapters = afterChapters.length > 0 ? afterChapters : beforeChapters;
  const chaptersFromAfter = afterChapters.length > 0;

  const chapters: PairedRecordingChapter[] = sourceChapters.map((chapter, index) => ({
    index,
    text: chapter.text,
    timeMs: chapter.timeMs,
  }));

  const beforeSteps = orderedBefore.filter(
    (mark): mark is StepMark => mark.kind === RECORDING_MARK_KIND.STEP,
  );

  const afterSteps = orderedAfter.filter(
    (mark): mark is StepMark => mark.kind === RECORDING_MARK_KIND.STEP,
  );

  const anchors = lcsAnchors(beforeSteps, afterSteps);

  const pairs: { readonly before: StepMark | undefined; readonly after: StepMark | undefined }[] =
    [];

  let beforeCursor = 0;
  let afterCursor = 0;

  for (const [bIdx, aIdx] of anchors) {
    const bGap = bIdx - beforeCursor;
    const aGap = aIdx - afterCursor;
    const gap = Math.max(bGap, aGap);

    for (let offset = 0; offset < gap; offset += 1) {
      pairs.push({
        before: offset < bGap ? beforeSteps[beforeCursor + offset] : undefined,
        after: offset < aGap ? afterSteps[afterCursor + offset] : undefined,
      });
    }

    pairs.push({ before: beforeSteps[bIdx], after: afterSteps[aIdx] });
    beforeCursor = bIdx + 1;
    afterCursor = aIdx + 1;
  }

  const bRest = beforeSteps.length - beforeCursor;
  const aRest = afterSteps.length - afterCursor;
  const rest = Math.max(bRest, aRest);

  for (let offset = 0; offset < rest; offset += 1) {
    pairs.push({
      before: offset < bRest ? beforeSteps[beforeCursor + offset] : undefined,
      after: offset < aRest ? afterSteps[afterCursor + offset] : undefined,
    });
  }

  const steps: PairedRecordingStep[] = pairs.map(({ before, after }, index) => ({
    index,
    text: after?.text ?? before?.text ?? "",
    timeMs: after?.timeMs ?? before?.timeMs ?? 0,
    beforeTimeMs: before?.timeMs,
    afterTimeMs: after?.timeMs,
    beforeNote: before?.note,
    afterNote: after?.note,
  }));

  if (chapters.length === 0) {
    return {
      chapters,
      steps,
      groups: steps.length === 0 ? [] : [{ key: "steps-leading", chapter: undefined, steps }],
    };
  }

  const leading: PairedRecordingStep[] = [];
  const byChapter: PairedRecordingStep[][] = chapters.map(() => []);

  for (const step of steps) {
    const anchorMs = chaptersFromAfter
      ? (step.afterTimeMs ?? step.beforeTimeMs ?? 0)
      : (step.beforeTimeMs ?? step.afterTimeMs ?? 0);

    let chapterIdx = -1;

    for (const chapter of chapters) {
      if (chapter.timeMs <= anchorMs) chapterIdx = chapter.index;
    }

    if (chapterIdx < 0) {
      leading.push(step);
    } else {
      byChapter[chapterIdx]?.push(step);
    }
  }

  const groups: PairedRecordingGroup[] = [];

  if (leading.length > 0) {
    groups.push({ key: "steps-leading", chapter: undefined, steps: leading });
  }

  for (const chapter of chapters) {
    groups.push({
      key: `chapter-${String(chapter.index)}-${chapter.text}`,
      chapter,
      steps: byChapter[chapter.index] ?? [],
    });
  }

  return { chapters, steps, groups };
}
