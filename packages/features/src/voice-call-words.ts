import type { CallAgentLine } from "./call-agent-line.js";
import { workingTime } from "./time-format.js";
import type { CallSpan } from "./voice-call-lines.js";
import { VOICE_CALL_STAGE, type VoiceCallStage } from "./voice-wire.js";

export const TALK_LABEL = {
  TALK: "Talk",
} as const;

export const CALL_CONTROL_LABEL = {
  CALL: "Call",
  MUTE_MICROPHONE: "Mute microphone",
  UNMUTE_MICROPHONE: "Unmute microphone",
  MUTE_SPEAKER: "Mute speaker",
  UNMUTE_SPEAKER: "Unmute speaker",
  END_CALL: "End call",
  TYPE: "Type a message",
} as const;

const CALL_LIVE_WORD = {
  CONNECTING: "Connecting…",
  LISTENING: "Listening",
  MUTED: "Muted",
  ENDING: "Ending…",
} as const;

const CALL_AGENT_WORD = {
  THINKING: "Thinking",
  WORKING: "Working",
} as const;

export const CALL_MARK_WORDS = {
  STARTED: "Call started",
  TEAMMATE_STARTED: "started a call",
  ENDED: "Call ended",
  TEAMMATE_ENDED: "ended a call",
} as const;

export function callLengthWords(span: CallSpan): string | undefined {
  return span.lengthMs === undefined || span.lengthMs <= 0 ? undefined : workingTime(span.lengthMs);
}

const BLANK_AGENT_LINE = {
  CONNECTING: "Connecting the call.",
  LISTENING: "Listening. Say what you want done.",
  WAITING: "Waiting for your first message.",
} as const;

export function blankAgentLine(callStands: boolean, ownStage: VoiceCallStage | undefined): string {
  if (ownStage === VOICE_CALL_STAGE.CONNECTING) return BLANK_AGENT_LINE.CONNECTING;

  return callStands || ownStage === VOICE_CALL_STAGE.LIVE
    ? BLANK_AGENT_LINE.LISTENING
    : BLANK_AGENT_LINE.WAITING;
}

export const CALL_LINE = {
  CONNECTING: "connecting",
  LIVE: "live",
  MUTED: "muted",
  ENDING: "ending",
} as const;

export interface CallLine {
  readonly kind: (typeof CALL_LINE)[keyof typeof CALL_LINE];
  readonly words: string;
}

export function callLine(
  call: { readonly stage: VoiceCallStage; readonly microphoneMuted: boolean },
  agent: CallAgentLine | undefined,
): CallLine {
  if (call.stage === VOICE_CALL_STAGE.CONNECTING)
    return { kind: CALL_LINE.CONNECTING, words: CALL_LIVE_WORD.CONNECTING };

  if (call.stage === VOICE_CALL_STAGE.ENDING)
    return { kind: CALL_LINE.ENDING, words: CALL_LIVE_WORD.ENDING };

  if (call.microphoneMuted) return { kind: CALL_LINE.MUTED, words: CALL_LIVE_WORD.MUTED };

  if (agent === undefined) return { kind: CALL_LINE.LIVE, words: CALL_LIVE_WORD.LISTENING };

  return {
    kind: CALL_LINE.LIVE,
    words:
      agent.action === undefined
        ? CALL_AGENT_WORD.THINKING
        : `${CALL_AGENT_WORD.WORKING} · ${agent.action}`,
  };
}
