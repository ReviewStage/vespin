import { QUEUE_PAUSE, type QueuePaused } from "./agent-queue-wire.js";
import { type AgentQueueChange, QUEUE_CHANGE } from "./agent-wire.js";
import { IRREVERSIBLE_WORDS } from "./words.js";

export const QUEUE_WORDS = {
  LIST: "Queued messages",
  STEER: "Steer",
  EDIT: "Edit",
  DELETE: "Delete",
  CANCEL: "Cancel",
  RESUME: "Resume",
  STOPPED: "Queue paused because you stopped the agent",
  TURN_FAILED: "Queue paused because the turn failed",
  REFUSED: "Queue paused: the next message could not be sent",
  BOOT_FAILED: "Queue paused until the machine starts",
  PAUSED: "Queue paused",
} as const;

export const QUEUE_DELETE_QUESTION = {
  TITLE: "Delete queued message?",
  BODY: `It will not be sent, and any files it carries go with it. ${IRREVERSIBLE_WORDS}`,
  VERB: "Delete message",
} as const;

export const QUEUE_REFUSED_WORDS: Readonly<Partial<Record<AgentQueueChange["change"], string>>> = {
  [QUEUE_CHANGE.ADD]: "Could not queue the message.",
  [QUEUE_CHANGE.EDIT]: "Could not save the queued message.",
  [QUEUE_CHANGE.DELETE]: "Could not delete the queued message.",
  [QUEUE_CHANGE.STEER]: "Could not send the queued message.",
  [QUEUE_CHANGE.REORDER]: "Could not reorder the queue.",
  [QUEUE_CHANGE.RESUME]: "Could not resume the queue.",
};

/** Why a member other than an agent's starter may not queue to it, as the service refuses one (`controlsQueue`), in a clause every client's refusal ends with. */
export const STARTER_ONLY_WORDS =
  "only the member who started an agent can message it where it runs on their own Mac or GitHub token, or on a plan only they write to";

export const QUEUE_LEFT_WORDS = "It already left the queue.";

const REFUSAL_WORDS: ReadonlyMap<string, string> = new Map([
  ["agent-plan-limit-reached", "your plan's usage limit was reached"],
  ["agent-credential-missing", "the agent's credential is missing"],
  ["agent-retired", "the agent's session has ended"],
  ["not-permitted", STARTER_ONLY_WORDS],
  ["unavailable", "Could not reach the agent"],
]);

export function pausedWords(paused: QueuePaused): string {
  if (paused.because === QUEUE_PAUSE.STOPPED) return QUEUE_WORDS.STOPPED;

  if (paused.because === QUEUE_PAUSE.TURN_FAILED) return QUEUE_WORDS.TURN_FAILED;

  if (paused.because === QUEUE_PAUSE.BOOT_FAILED) return QUEUE_WORDS.BOOT_FAILED;
  const why = paused.refusal === undefined ? undefined : REFUSAL_WORDS.get(paused.refusal);

  return why === undefined ? QUEUE_WORDS.REFUSED : `${QUEUE_WORDS.PAUSED}: ${why}`;
}
