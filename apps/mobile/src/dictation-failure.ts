import {
  FAILURE_KIND,
  FAILURE_SURFACE,
  type ShownFailureReport,
  writeFailureReport,
} from "@repo/features/shown-failure";
import { Predicate } from "effect";

export const DICTATION_STEP = {
  OPEN_MICROPHONE: "open_microphone",
  STOP_RECORDING: "stop_recording",
  TRANSCRIBE: "transcribe",
  SEND: "send",
  DEACTIVATE_AUDIO: "deactivate_audio",
  RELEASE_MICROPHONE: "release_microphone",
  DELETE_CLIP: "delete_clip",
} as const;

export type DictationStep = (typeof DICTATION_STEP)[keyof typeof DICTATION_STEP];

const HOLDS_WORDS: ReadonlySet<DictationStep> = new Set([
  DICTATION_STEP.TRANSCRIBE,
  DICTATION_STEP.SEND,
]);

const CAUSES_MOST = 5;

interface WordlessCause {
  readonly name: string | number | undefined;
  readonly _tag: string | number | undefined;
  readonly failure: string | number | undefined;
  readonly refusal: string | number | undefined;
  readonly fault: string | number | undefined;
  readonly code: string | number | undefined;
  readonly status: string | number | undefined;
  readonly traceId: string | number | undefined;
  readonly cause: WordlessCause | undefined;
}

function factOf(cause: unknown, fact: string): string | number | undefined {
  if (!Predicate.hasProperty(cause, fact)) return undefined;
  const read = cause[fact];

  return Predicate.isString(read) || Predicate.isNumber(read) ? read : undefined;
}

function withoutWords(cause: unknown, left = CAUSES_MOST): WordlessCause {
  const beneath = Predicate.hasProperty(cause, "cause") ? cause.cause : undefined;

  return {
    name: factOf(cause, "errorName") ?? factOf(cause, "name"),
    _tag: factOf(cause, "_tag"),
    failure: factOf(cause, "failure"),
    refusal: factOf(cause, "refusal"),
    fault: factOf(cause, "fault"),
    code: factOf(cause, "code"),
    status: factOf(cause, "status"),
    traceId: factOf(cause, "traceId"),
    cause: left > 1 && Predicate.isObject(beneath) ? withoutWords(beneath, left - 1) : undefined,
  };
}

export function dictationFailureReport(
  step: DictationStep,
  cause: unknown,
  state: Parameters<typeof writeFailureReport>[1],
): ShownFailureReport {
  const failure = {
    cause: HOLDS_WORDS.has(step) ? withoutWords(cause) : cause,
    kind: FAILURE_KIND.UNEXPECTED,
  };

  return { ...writeFailureReport(failure, state), surface: FAILURE_SURFACE.DICTATION, act: step };
}
