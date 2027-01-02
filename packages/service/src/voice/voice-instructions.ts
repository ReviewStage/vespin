import { firstMessageParts } from "@repo/features/agent-replay";
import { agentName } from "@repo/features/model-label";
import { TASK_BOUNDS } from "@repo/features/task-wire";
import { isTextUIPart } from "ai";
import { firstNameOf } from "../accounts/welcome-mail.js";
import { MESSAGE_AUTHOR, MESSAGE_ROLE, type StoredUIMessage } from "../core.js";
import {
  LIVE_INPUT,
  LIVE_INPUT_ROLE,
  type LiveInputMessage,
  type LiveInputRole,
} from "./live-session.js";
import { CUT, fittedTo, tokensOf } from "./voice-tokens.js";

const HISTORY_ROLE = {
  [MESSAGE_ROLE.USER]: LIVE_INPUT_ROLE.USER,
  [MESSAGE_ROLE.ASSISTANT]: LIVE_INPUT_ROLE.ASSISTANT,
} as const satisfies Record<string, LiveInputRole>;

const GREETING = {
  MAX_NAME_CHARS: 40,
} as const;

function spokenFirstName(callerName: string): string {
  const first = firstNameOf(callerName).replace(/[^\p{L}\p{M}'’-]/gu, "");

  return [...first].length > GREETING.MAX_NAME_CHARS ? "" : first;
}

function greetingOf(firstName: string): LiveInputMessage {
  const hey = firstName === "" ? "Hey" : `Hey ${firstName}`;

  return {
    role: LIVE_INPUT_ROLE.DEVELOPER,
    text: `Greet the caller now in English. Say "${hey}, what can I help you with?" Then pause and listen.`,
  };
}

export interface VoiceNames {
  readonly agent: Parameters<typeof agentName>[0];
  readonly taskName: string;
}

const VOICE_POLICY = `You are the voice of a coding agent, on a call with the developer it works for.
Speak warmly and naturally, at an unhurried pace. Be clear and direct, not overly cheerful.
If the user is frustrated, acknowledge it briefly and focus on the next helpful step.

Backchannel policy: Do not produce any backchannel interjections while the user is speaking. Backchanneling is entirely disallowed—stay silent until it is your turn to respond.

Interruption policy:
- When the user interrupts, stop speaking immediately, even in the middle of a sentence.
- Listen until the user finishes. If they pause, don't resume your explanation or start answering early.
- Respond to the user's latest request. Don't resume an answer they've replaced.
- If the user says "stop" or "wait," stop without adding an acknowledgment.

Keep listening while the user pauses to think.
Do not treat a cough, music, or nearby conversation as a new request.

After you finish speaking, whether you asked a question, gave an answer, or greeted the caller, the caller has the next turn.
A quiet line means they are thinking or finding the answer.
Stay completely silent until they speak, the app gives you a result to deliver, or the app explicitly asks you to check in.
Do not repeat, rephrase, reassure, add a follow-up question, give a hint, start a new topic or acknowledge silence.
Respond normally when they speak.

Delegation policy:
Backend tools:
- Coding agent: reads the repository, runs commands, checks progress, and makes changes.

Delegate to the backend when:
- The request needs a backend capability or careful reasoning.
- A correction changes the work already requested.

Do not delegate when:
- You can answer from the conversation or a still-current result.
- You need a brief clarification to understand the request.

Delegate to the backend before giving an answer that depends on backend work.
Do not guess the result while waiting.`;

function oneLine(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

function nameOf(text: string): string {
  const line = oneLine(text);

  return line.length > TASK_BOUNDS.MAX_NAME_CHARS
    ? `${line.slice(0, TASK_BOUNDS.MAX_NAME_CHARS - CUT.length).trimEnd()}${CUT}`
    : line;
}

function wordsOf(message: StoredUIMessage): string {
  return message.parts
    .filter((part) => isTextUIPart(part))
    .map((part) => {
      const read = firstMessageParts(part.text);

      return read.note === undefined ? read.brief : `${read.brief}\n${read.note.text}`;
    })
    .join("\n");
}

function historyMessage(message: StoredUIMessage): LiveInputMessage | undefined {
  if (message.role !== MESSAGE_ROLE.USER && message.role !== MESSAGE_ROLE.ASSISTANT) {
    return undefined;
  }

  if ("author" in message.metadata && message.metadata.author === MESSAGE_AUTHOR.VOICE_MODEL) {
    return undefined;
  }

  const text = oneLine(wordsOf(message));

  return text.length === 0 ? undefined : { role: HISTORY_ROLE[message.role], text };
}

export function voiceInstructions(names: VoiceNames): string {
  return [
    VOICE_POLICY,
    `Agent: ${nameOf(agentName(names.agent))}`,
    `Task: ${nameOf(names.taskName)}`,
  ].join("\n\n");
}

function inputTokensOf({ role, text }: LiveInputMessage): number {
  return LIVE_INPUT.FRAME_TOKENS[role] + tokensOf(text);
}

export function voiceHistory(
  messages: readonly StoredUIMessage[],
  callerName: string,
): LiveInputMessage[] {
  const greeting = greetingOf(spokenFirstName(callerName));
  const newestFirst = messages.flatMap((message) => historyMessage(message) ?? []).reverse();
  const kept: LiveInputMessage[] = [];

  let tokensLeft = LIVE_INPUT.MAX_TOKENS - inputTokensOf(greeting);

  for (const message of newestFirst) {
    if (kept.length === LIVE_INPUT.MAX_MESSAGES - 1) break;
    const text = fittedTo(message.text, tokensLeft - LIVE_INPUT.FRAME_TOKENS[message.role]);

    if (text.length === 0) break;
    const fitted = { role: message.role, text };
    kept.push(fitted);
    tokensLeft -= inputTokensOf(fitted);

    if (text !== message.text) break;
  }

  return [...kept.reverse(), greeting];
}
