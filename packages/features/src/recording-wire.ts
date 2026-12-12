import { arrayReadingKnown, itemKind } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Schema } from "effect";

export const RECORDING_LIMITS = {
  MAX_SECONDS: 600,
  CAPTION_MAX_CHARS: 300,
  MARK_TEXT_MAX_CHARS: 40,
  MARK_NOTE_MAX_CHARS: 40,
  MAX_MARKS: 200,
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

export type RecordingMarkKind = (typeof RECORDING_MARK_KIND)[keyof typeof RECORDING_MARK_KIND];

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

export const recordingChapterMarkSchema = Schema.Struct({
  kind: Schema.Literal(RECORDING_MARK_KIND.CHAPTER),
  timeMs: recordingMarkTimeMsSchema,
  text: recordingMarkTextSchema,
});

export const recordingStepMarkSchema = Schema.Struct({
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
