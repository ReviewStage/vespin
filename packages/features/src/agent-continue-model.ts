import { agentFailureWords, mendedByNewAgent } from "./agent-failure-words.js";
import {
  AGENT_FAILURE,
  AGENT_STATUS,
  type AgentFailure,
  type AgentRuntime,
  type AgentStatus,
  type AgentSummary,
} from "./agent-wire.js";
import { FAILURE_REASON, type FailureReason } from "./failure-remedy.js";

export const CONTINUE_LABEL = "Continue in new agent";

export const CONTINUE_AGAIN_LABEL = "Continue again";

export const CONTINUE_OTHER_MODEL_LABEL = "Continue on another model";

export function endLineReason(failure: AgentFailure | undefined, starter?: string): FailureReason {
  return failure === AGENT_FAILURE.PROVIDER_KEY && starter === undefined
    ? FAILURE_REASON.API_KEY
    : FAILURE_REASON.OTHER;
}

function continuationsOf(
  agentId: string,
  agents: readonly AgentSummary[] | undefined,
  archived: readonly AgentSummary[] | undefined,
): readonly AgentSummary[] {
  return [...(agents ?? []), ...(archived ?? [])]
    .filter((each) => each.from?.agentId === agentId && each.from.messageId === undefined)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function continuedByIds(
  agent: AgentSummary,
  agents: readonly AgentSummary[] | undefined,
  archived: readonly AgentSummary[] | undefined,
): readonly string[] {
  const named = (agent.continuedBy ?? [])
    .filter((each) => !each.forked && each.messageId === undefined)
    .map((each) => each.agentId);

  const listed = continuationsOf(agent.id, agents, archived).map((each) => each.id);

  return [...new Set([...named, ...listed])];
}

export function continuedByTitles(agent: AgentSummary): ReadonlyMap<string, string> {
  const titled = (agent.continuedBy ?? []).flatMap((each) =>
    each.title === null ? [] : [[each.agentId, each.title] as const],
  );

  return new Map(titled);
}

export function endLineContinues(status: AgentStatus, endReason: FailureReason): boolean {
  return status === AGENT_STATUS.FAILED && endReason !== FAILURE_REASON.API_KEY;
}

export function endLineOffersContinue(input: {
  readonly status: AgentStatus;
  readonly endReason: FailureReason;
  readonly failure: AgentFailure | undefined;
  readonly continued: boolean;
  readonly boxClosed: boolean;
}): boolean {
  if (!endLineContinues(input.status, input.endReason)) return false;

  if (input.continued) return true;

  return !input.boxClosed && mendedByNewAgent(input.failure);
}

export function settledFailure(agent: {
  readonly status: AgentStatus;
  readonly turn?: { readonly failure?: AgentFailure | undefined } | undefined;
}): AgentFailure | undefined {
  if (agent.turn !== undefined) return agent.turn.failure;

  return agent.status === AGENT_STATUS.FAILED ? AGENT_FAILURE.NOT_STARTED : undefined;
}

const FAILED_UNSAID = "the run ended without saying why";

function failedReason(
  failure: AgentFailure | undefined,
  starter: string | undefined,
  continuable: boolean,
  runtime: AgentRuntime | undefined,
): string {
  const words =
    failure === undefined ? undefined : agentFailureWords(failure, starter, continuable, runtime);

  return words ?? FAILED_UNSAID;
}

export function failedLineWords(
  failure: AgentFailure | undefined,
  starter: string | undefined,
  continuable: boolean,
  runtime?: AgentRuntime,
): string {
  return `Run stopped: ${failedReason(failure, starter, continuable, runtime)}.`;
}

export function failedReasonWords(
  failure: AgentFailure | undefined,
  starter: string | undefined,
  continuable: boolean,
  runtime?: AgentRuntime,
): string {
  const reason = failedReason(failure, starter, continuable, runtime);

  return `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`;
}
