import {
  type AgentPendingApproval,
  APPROVAL_STATUS,
  APPROVAL_STATUS_OF_ANSWER,
  type ApprovalAnswer,
  type ApprovalAnswerAnswer,
  type ApprovalStatus,
  CONNECTION_CHOICE,
} from "./agent-approval-wire.js";
import { AGENT_CALL_FAILURE } from "./agent-view.js";
import { countWords } from "./words.js";

export const HELD_WORDS = {
  WAITING: "Waiting for approval",
  ALLOWED: "Allowed",
  ALLOWED_FOR_AGENT: "Always allowed",
  DENIED: "Denied",
  EXPIRED: "Expired",
  ELSEWHERE: "Answered elsewhere",
} as const;

export const APPROVAL_PRESS_WORDS = {
  ALLOW: "Allow",
  ALLOW_FOR_AGENT: "Always allow",
  ALLOW_SENDERS: "Always allow these senders",
  ALLOWING: "Allowing",
  DENY: "Deny",
  DENYING: "Denying",
} as const;

export const DENY_WHY_WORDS = {
  LABEL: "Why you denied it",
  PLACEHOLDER: "Tell the agent why (optional)",
} as const;

export const ALWAYS_ALLOW_COMMAND_WORDS = {
  BEFORE: `${APPROVAL_PRESS_WORDS.ALLOW_FOR_AGENT} won't ask again for `,
  AFTER: " in any of your agents.",
} as const;

const ANSWER_FAILED = {
  NOT_PERMITTED: "Only a member who controls this agent can answer it.",
  NOT_FOUND: "This approval is no longer here.",
  UNANSWERED: "The answer did not reach the agent. Try again.",
} as const;

export const DENIES_WAITING = "Sending a message denies the waiting approval.";

const SUBAGENT_ASKS = "Asked by a subagent.";

const SETTLED_WORD = {
  [APPROVAL_STATUS.PENDING]: undefined,
  [APPROVAL_STATUS.ALLOWED]: HELD_WORDS.ALLOWED,
  [APPROVAL_STATUS.ALLOWED_FOR_AGENT]: HELD_WORDS.ALLOWED_FOR_AGENT,
  [APPROVAL_STATUS.DENIED]: HELD_WORDS.DENIED,
  [APPROVAL_STATUS.EXPIRED]: HELD_WORDS.EXPIRED,
} as const satisfies Record<ApprovalStatus, string | undefined>;

export const ALWAYS_ALLOW = {
  NONE: "none",
  AGENT: "agent",
  SENDERS: "senders",
} as const;

export type AlwaysAllow = (typeof ALWAYS_ALLOW)[keyof typeof ALWAYS_ALLOW];

export function alwaysAllowOf(approval: AgentPendingApproval): AlwaysAllow {
  if (approval.connection === undefined) return ALWAYS_ALLOW.AGENT;

  return approval.choices?.includes(CONNECTION_CHOICE.ALLOW_OWNER_ALWAYS) === true
    ? ALWAYS_ALLOW.SENDERS
    : ALWAYS_ALLOW.NONE;
}

export interface HeldAsk<Answering, Failure> {
  readonly approval: AgentPendingApproval;
  readonly answering?: Answering | undefined;
  readonly settled?: string | undefined;
  readonly vanished?: boolean | undefined;
  readonly messaged?: boolean | undefined;
  readonly error?: Failure | undefined;
}

export interface AgentAsks<Answering, Failure> {
  readonly agentId: string;
  readonly held: ReadonlyMap<string, HeldAsk<Answering, Failure>>;
}

export function pressedAsk<Answering extends ApprovalAnswer, Failure>(
  ask: HeldAsk<Answering, Failure>,
  press: Answering,
): HeldAsk<Answering, Failure> {
  return {
    ...ask,
    answering: press,
    settled: SETTLED_WORD[APPROVAL_STATUS_OF_ANSWER[press]],
    error: undefined,
  };
}

interface AnswerRefusal {
  readonly failure: string;
  readonly approvalStatus?: ApprovalStatus | undefined;
}

export function answeredAsk<Answering, Failure, Refusal extends AnswerRefusal>(
  ask: HeldAsk<Answering, Failure>,
  answered: ApprovalAnswerAnswer | Refusal,
  failed: (refusal: Refusal) => HeldAsk<Answering, Failure>,
): HeldAsk<Answering, Failure> {
  if ("approval" in answered) {
    return { ...ask, answering: undefined, settled: SETTLED_WORD[answered.approval.status] };
  }

  if (answered.approvalStatus === undefined) return failed(answered);

  return { ...ask, answering: undefined, settled: SETTLED_WORD[answered.approvalStatus] };
}

function vanishedLine(byMessage: boolean, running: boolean): string {
  if (byMessage) return HELD_WORDS.DENIED;

  return running ? HELD_WORDS.ELSEWHERE : HELD_WORDS.EXPIRED;
}

export function heldWith<Answering, Failure>(
  held: ReadonlyMap<string, HeldAsk<Answering, Failure>>,
  pending: readonly AgentPendingApproval[],
  running: boolean,
): ReadonlyMap<string, HeldAsk<Answering, Failure>> {
  const waiting = new Set(pending.map((each) => each.id));
  const next = new Map(held);

  for (const approval of pending) {
    const was = next.get(approval.id);

    if (was === undefined) next.set(approval.id, { approval });
    else if (was.vanished === true) next.set(approval.id, { approval, error: was.error });
  }

  for (const [id, ask] of next) {
    if (waiting.has(id) || ask.settled !== undefined || ask.answering !== undefined) continue;
    next.set(id, { ...ask, settled: vanishedLine(ask.messaged === true, running), vanished: true });
  }

  return next;
}

export function sameHeld<Ask>(a: ReadonlyMap<string, Ask>, b: ReadonlyMap<string, Ask>): boolean {
  if (a.size !== b.size) return false;

  for (const [id, ask] of a) if (b.get(id) !== ask) return false;

  return true;
}

function markedAsk<Answering, Failure>(
  ask: HeldAsk<Answering, Failure>,
  messaged: boolean,
  running: boolean,
): HeldAsk<Answering, Failure> {
  if (messaged) return ask.settled === undefined ? { ...ask, messaged: true } : ask;

  if (ask.messaged !== true) return ask;

  return ask.vanished === true
    ? { ...ask, messaged: false, settled: vanishedLine(false, running) }
    : { ...ask, messaged: false };
}

export function settledIn<Answering, Failure>(
  was: AgentAsks<Answering, Failure>,
  agentId: string,
  id: string,
  change: (ask: HeldAsk<Answering, Failure>) => HeldAsk<Answering, Failure>,
): AgentAsks<Answering, Failure> {
  const ask = was.held.get(id);

  if (was.agentId !== agentId || ask === undefined) return was;

  return { ...was, held: new Map(was.held).set(id, change(ask)) };
}

export function markedIn<Answering, Failure>(
  was: AgentAsks<Answering, Failure>,
  agentId: string,
  ids: readonly string[],
  messaged: boolean,
  running: boolean,
): AgentAsks<Answering, Failure> {
  if (was.agentId !== agentId) return was;
  const next = new Map(was.held);

  for (const id of ids) {
    const ask = next.get(id);

    if (ask !== undefined) next.set(id, markedAsk(ask, messaged, running));
  }

  return { ...was, held: next };
}

export function sortedAsks<Answering, Failure>(
  held: ReadonlyMap<string, HeldAsk<Answering, Failure>>,
): readonly HeldAsk<Answering, Failure>[] {
  return [...held.values()].toSorted((a, b) => a.approval.askedAt - b.approval.askedAt);
}

type AnswerFailed = {
  readonly words: string;
  readonly refused: boolean;
};

export function answerFailedOf(failure: string): AnswerFailed {
  if (failure === AGENT_CALL_FAILURE.NOT_PERMITTED) {
    return { words: ANSWER_FAILED.NOT_PERMITTED, refused: true };
  }

  if (failure === AGENT_CALL_FAILURE.NOT_FOUND) {
    return { words: ANSWER_FAILED.NOT_FOUND, refused: true };
  }

  return { words: ANSWER_FAILED.UNANSWERED, refused: false };
}

export function heldAbout(approval: AgentPendingApproval): string | undefined {
  const asker = approval.subagentId === undefined ? undefined : SUBAGENT_ASKS;

  const why =
    approval.description === approval.input.description ? undefined : approval.description;

  const question = approval.connection === undefined ? undefined : approval.title;
  const words = [asker, question, why].filter((each) => each !== undefined);

  return words.length === 0 ? undefined : words.join(" ");
}

export function waitingOnYouWords(waiting: number): string {
  return `Waiting on you · ${countWords(waiting, { one: "approval", many: "approvals" })}`;
}
