/**
 * voice-call-words.ts -- what a voice call's presses and lines say, the same on every client: Talk, the mutes, End call, where the call stands, what its agent does, and the marks a call leaves in its agent's transcript.
 */

import type { CallAgentLine } from "./call-agent-line.js";
import { workingTime } from "./time-format.js";
import type { CallSpan } from "./voice-call-lines.js";
import { VOICE_CALL_STAGE, type VoiceCallStage } from "./voice-wire.js";

/** Talk's name for a reader and its hover: what it does, or, with no OpenAI API key saved, what a call needs first. */
export const TALK_LABEL = {
  TALK: "Talk",
  KEY_MISSING: "Add an OpenAI API key",
} as const;

/** Each call control's name for a reader and its hover, by whether it is on. */
export const CALL_CONTROL_LABEL = {
  MUTE_MICROPHONE: "Mute microphone",
  UNMUTE_MICROPHONE: "Unmute microphone",
  MUTE_SPEAKER: "Mute speaker",
  UNMUTE_SPEAKER: "Unmute speaker",
  END_CALL: "End call",
} as const;

/** What a call's status says, as the call card's voice line draws it: coming up, live, muted, or on its way down. */
export const CALL_LIVE_WORD = {
  CONNECTING: "Connecting…",
  LIVE: "On call",
  MUTED: "Muted",
  ENDING: "Ending…",
} as const;

/** The agent's line's words, subject-free like the voice's: what it says with no command pending, and what leads the command it runs. */
export const CALL_AGENT_WORD = {
  THINKING: "Thinking",
  WORKING: "Working",
} as const;

/** What a call's marks in its agent's transcript say: "Call started" and "Call ended" for the reader's own call, and what follows a teammate's name for theirs. */
export const CALL_MARK_WORDS = {
  STARTED: "Call started",
  TEAMMATE_STARTED: "started a call",
  ENDED: "Call ended",
  TEAMMATE_ENDED: "ended a call",
} as const;

/** How long a call ran, as its end mark says it (`CallSpan`'s `lengthMs`); none where its rows say no time, or no time passed. */
export function callLengthWords(span: CallSpan): string | undefined {
  return span.lengthMs === undefined || span.lengthMs <= 0 ? undefined : workingTime(span.lengthMs);
}

/** What the empty transcript of an agent started blank says: its call connecting, the call listening for its first words, or the box waiting on them. */
export const BLANK_AGENT_LINE = {
  CONNECTING: "Connecting the call.",
  LISTENING: "Listening. Say what you want done.",
  WAITING: "Waiting for your first message.",
} as const;

/**
 * The line an agent started blank stands on before its first words, as
 * Talk in a new agent's box starts one: no agent is starting, since none
 * runs until it is told what to do, so it says what it waits on instead:
 * the reader's own call into it connecting (`ownStage`), a call standing on
 * it (`callStands`, anyone's) or the reader's live, or neither.
 */
export function blankAgentLine(callStands: boolean, ownStage: VoiceCallStage | undefined): string {
  if (ownStage === VOICE_CALL_STAGE.CONNECTING) return BLANK_AGENT_LINE.CONNECTING;

  return callStands || ownStage === VOICE_CALL_STAGE.LIVE
    ? BLANK_AGENT_LINE.LISTENING
    : BLANK_AGENT_LINE.WAITING;
}

/**
 * The call's line in words, as the call card's status line says it:
 * "Connecting…" or "Ending…" while the call is not up, and while it is, the
 * agent's line while it works, "Thinking", or "Working" and the command it
 * runs; nothing while the agent is idle.
 */
export function callLineWords(
  stage: VoiceCallStage,
  agent: CallAgentLine | undefined,
): string | undefined {
  if (stage === VOICE_CALL_STAGE.CONNECTING) return CALL_LIVE_WORD.CONNECTING;

  if (stage === VOICE_CALL_STAGE.ENDING) return CALL_LIVE_WORD.ENDING;

  if (agent === undefined) return undefined;

  return agent.action === undefined
    ? CALL_AGENT_WORD.THINKING
    : `${CALL_AGENT_WORD.WORKING} · ${agent.action}`;
}
