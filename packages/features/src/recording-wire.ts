import { describeWire } from "@repo/wire/effect";
import { Schema } from "effect";

export const RECORDING_LIMITS = {
  MAX_SECONDS: 120,
  CAPTION_MAX_CHARS: 300,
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

export const recordingCaptionSchema = describeWire(
  Schema.String.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(RECORDING_LIMITS.CAPTION_MAX_CHARS),
    Schema.isPattern(/^[^\r\n]*$/u),
  ),
  "What the recording shows, in one line, which the transcript shows under it.",
);
