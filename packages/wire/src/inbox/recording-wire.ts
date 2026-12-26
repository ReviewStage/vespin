import { Schema } from "effect";
import { describeWire } from "../effect/json-schema.js";
import { arrayReadingKnown, itemKind } from "../lenient-read.js";

export const RECORDING_LIMITS = {
  MAX_SECONDS: 600,
  CAPTION_MAX_CHARS: 300,
  MARK_TEXT_MAX_CHARS: 40,
  MARK_NOTE_MAX_CHARS: 40,
  COMPARISON_LABEL_MAX_CHARS: 32,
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

export const recordingMarkTimeMsSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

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
