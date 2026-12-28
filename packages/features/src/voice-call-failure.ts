import { Predicate } from "effect";
import { CALL_FAULT } from "./account-call.js";
import { callRefusalWords, type RefusedCall } from "./agent-refusal-words.js";
import { AGENT_CALL_FAILURE } from "./agent-view.js";
import type { FailureFacts } from "./failure-facts.js";
import {
  FAILURE_KIND,
  FAILURE_SURFACE,
  type ShownFailureReport,
  writeFailureReport,
} from "./shown-failure.js";
import { VOICE_CALL_FAILURE, type VoiceCallFailure } from "./voice-call-session.js";
import { ACT_UNREACHED_WORDS } from "./words.js";

interface VoiceCallRefusal extends RefusedCall {
  readonly cause?: FailureFacts | undefined;
}

export function voiceCallRefused(answer: VoiceCallRefusal, starter: string | undefined) {
  const { failure, cause } = answer;

  return {
    failure:
      failure === AGENT_CALL_FAILURE.OPENAI_KEY_MISSING
        ? VOICE_CALL_FAILURE.OPENAI_KEY_MISSING
        : VOICE_CALL_FAILURE.NOT_STARTED,
    cause: cause ?? { failure },
    words:
      cause?.fault === CALL_FAULT.NETWORK ? ACT_UNREACHED_WORDS : callRefusalWords(answer, starter),
  };
}

function refused(failure: VoiceCallFailure, cause: unknown): boolean {
  return (
    failure === VOICE_CALL_FAILURE.MICROPHONE_DENIED ||
    (Predicate.hasProperty(cause, "failure") && cause.failure !== AGENT_CALL_FAILURE.UNANSWERED)
  );
}

export function voiceCallFailureReport(
  failure: VoiceCallFailure,
  cause: unknown,
  state: Parameters<typeof writeFailureReport>[1],
): ShownFailureReport {
  const kind = refused(failure, cause) ? FAILURE_KIND.REFUSED : FAILURE_KIND.UNEXPECTED;

  return { ...writeFailureReport({ cause, kind }, state), surface: FAILURE_SURFACE.VOICE_CALL };
}
