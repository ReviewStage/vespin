import type { AgentPermissionMode } from "./agent-approval-wire.js";
import type { AgentStartParams } from "./agent-view.js";
import type { AgentRunsOnRequest, AgentSummary, MessageAttachment } from "./agent-wire.js";
import { choiceRequest } from "./model-effort.js";
import type { ModelChoice } from "./models-wire.js";
import { cardTitle } from "./plain-words.js";

export const FORK_WORDS = {
  ACTION: "Fork to new agent",
  OF: "Fork of",
  CONTINUE_OF: "Continue of",
  AT: "at",
  TO: "Forked to",
  DROP: "Drop the fork",
  DROP_CONTINUE: "Drop the continue",
  OPEN_SOURCE: "Open the message",
} as const;

const OPENING = { WORDS: 8, CHARS: 60 } as const;

const ELLIPSIS = "…";

export interface AgentFork {
  readonly agentId: string;
  readonly messageId?: string;
  readonly opening: string;
}

export function continueFork(agentId: string): AgentFork {
  return { agentId, opening: "" };
}

const START_STAGE_WORDS = {
  COPYING_BEFORE: "Copying ",
  COPYING_AFTER: "'s work…",
  STARTING: "Starting the new agent…",
} as const;

const COPY_STAGE_MS = 3_000;

export type ForkStart = Omit<AgentStartParams, "taskId">;

export function messageOpening(words: string): string {
  const whole = cardTitle(words)
    .split(/\s+/)
    .filter((word) => word !== "")
    .join(" ");

  let quote = whole.split(" ").slice(0, OPENING.WORDS).join(" ");

  if (quote.length > OPENING.CHARS) quote = quote.slice(0, OPENING.CHARS).trimEnd();

  return quote.length < whole.length ? `${quote}${ELLIPSIS}` : quote;
}

export function forkChoice(source: AgentSummary): ModelChoice {
  return choiceRequest({
    model: source.model,
    effort: source.effort,
    ...(source.contextWindow === undefined ? undefined : { contextWindow: source.contextWindow }),
  });
}

function forkFrom({ agentId, messageId }: AgentFork): NonNullable<ForkStart["from"]> {
  return messageId === undefined ? { agentId } : { agentId, messageId };
}

export function forkStart(input: {
  readonly draftId: string;
  readonly fork: AgentFork;
  readonly words: string;
  readonly attachments: readonly MessageAttachment[];
  readonly choice: ModelChoice | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  readonly runsOn?: AgentRunsOnRequest | undefined;
  readonly permissionMode?: AgentPermissionMode | undefined;
}): ForkStart {
  const note = input.words.trim();
  const { attachments, choice, disabledServers, runsOn, permissionMode } = input;

  return {
    idempotencyKey: input.draftId,
    from: forkFrom(input.fork),
    ...(note === "" && attachments.length === 0 ? undefined : { note }),
    ...(attachments.length === 0 ? undefined : { attachments }),
    ...(disabledServers === undefined ? undefined : { disabledServers }),
    ...(choice === undefined ? undefined : choiceRequest(choice)),
    ...(runsOn === undefined ? undefined : { runsOn }),
    ...(permissionMode === undefined ? undefined : { permissionMode }),
  };
}

export function startingWords(source: string, elapsedMs: number | undefined): string {
  return elapsedMs !== undefined && elapsedMs >= COPY_STAGE_MS
    ? START_STAGE_WORDS.STARTING
    : `${START_STAGE_WORDS.COPYING_BEFORE}${source}${START_STAGE_WORDS.COPYING_AFTER}`;
}

export function forksOf(
  agents: readonly AgentSummary[],
  sourceId: string,
): ReadonlyMap<string, readonly string[]> {
  const forks = new Map<string, string[]>();
  const started = [...agents].sort((a, b) => a.createdAt - b.createdAt);

  for (const agent of started) {
    const messageId = agent.from?.agentId === sourceId ? agent.from.messageId : undefined;

    if (messageId === undefined) continue;
    const held = forks.get(messageId);

    if (held === undefined) forks.set(messageId, [agent.id]);
    else held.push(agent.id);
  }

  return forks;
}
