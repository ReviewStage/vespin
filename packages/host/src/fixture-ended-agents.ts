import {
  AGENT_FAILURE,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentFailure,
  type AgentStatus,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { MESSAGE_ROLE, TURN_STATUS, type TurnStatus } from "@repo/wire";
import type { AppTranscript } from "./app-state.js";

const MINUTE = 60_000;

const FIXTURE_ENDED_AGENT = {
  STOPPED: "d637f97a-b2e3-4f0c-87ce-e3f4051627a1",
  FAILED_CONTINUE: "d637f97a-b2e3-4f0c-87ce-e3f4051627a2",
  FAILED_RETRY: "d637f97a-b2e3-4f0c-87ce-e3f4051627a3",
  NEVER_STARTED: "d637f97a-b2e3-4f0c-87ce-e3f4051627a4",
} as const;

type EndedAgentId = (typeof FIXTURE_ENDED_AGENT)[keyof typeof FIXTURE_ENDED_AGENT];

interface EndedRun {
  readonly turn: TurnStatus;
  readonly turnId: string;
  readonly askedId: string;
  readonly wroteId: string;
  readonly failure: AgentFailure | undefined;
  readonly asked: string;
  readonly wrote: string;
}

interface EndedAgent {
  readonly title: string;
  readonly status: AgentStatus;
  readonly run: EndedRun | undefined;
}

const ENDED: Readonly<Record<EndedAgentId, EndedAgent>> = {
  [FIXTURE_ENDED_AGENT.STOPPED]: {
    title: "Backfill ledger currency codes",
    status: AGENT_STATUS.CANCELED,
    run: {
      turn: TURN_STATUS.CANCELED,
      turnId: "d637f97a-b2e3-4f0c-87ce-e3f4051627b1",
      askedId: "fixture-stopped-asked",
      wroteId: "fixture-stopped-turn",
      failure: undefined,
      asked: "Backfill the currency code on every ledger row written before March.",
      wrote: "Reading the ledger rows written before March to find the ones with no currency code.",
    },
  },
  [FIXTURE_ENDED_AGENT.FAILED_CONTINUE]: {
    title: "Reconcile a year of ledger rounding",
    status: AGENT_STATUS.FAILED,
    run: {
      turn: TURN_STATUS.FAILED,
      turnId: "d637f97a-b2e3-4f0c-87ce-e3f4051627b2",
      askedId: "fixture-overflow-asked",
      wroteId: "fixture-overflow-turn",
      failure: AGENT_FAILURE.CONTEXT_OVERFLOW,
      asked: "Reconcile the rounding of every month this year against the bank's statements.",
      wrote: "January through August reconcile to the cent. Reading September's statement next.",
    },
  },
  [FIXTURE_ENDED_AGENT.FAILED_RETRY]: {
    title: "Check rounding against the bank feed",
    status: AGENT_STATUS.FAILED,
    run: {
      turn: TURN_STATUS.FAILED,
      turnId: "d637f97a-b2e3-4f0c-87ce-e3f4051627b3",
      askedId: "fixture-sandbox-asked",
      wroteId: "fixture-sandbox-turn",
      failure: AGENT_FAILURE.SANDBOX,
      asked: "Check the ledger's rounding against this week's bank feed.",
      wrote: "Cloning the ledger repository to read this week's rounding.",
    },
  },
  [FIXTURE_ENDED_AGENT.NEVER_STARTED]: {
    title: "Archive last year's ledger exports",
    status: AGENT_STATUS.FAILED,
    run: undefined,
  },
};

export const FIXTURE_ENDED_AGENT_IDS: readonly EndedAgentId[] = Object.values(FIXTURE_ENDED_AGENT);

export function fixtureEndedAgent(base: AgentSummary, agentId: EndedAgentId): AgentSummary {
  const { title, status, run } = ENDED[agentId];
  const agent = { ...base, id: agentId, title, status };

  if (run === undefined) return agent;

  return {
    ...agent,
    turnId: run.turnId,
    turn: {
      id: run.turnId,
      queuedAt: base.createdAt,
      status: run.turn,
      ...(run.failure === undefined ? undefined : { failure: run.failure }),
    },
  };
}

export function fixtureEndedTranscript(
  agentId: EndedAgentId,
  startedAt: number,
  starter: { readonly userId: string; readonly name: string },
): AppTranscript {
  return endedTranscript(ENDED[agentId], startedAt, starter);
}

const ALERTS_ENDED: EndedAgent = {
  title: "Wire usage alerts",
  status: AGENT_STATUS.FAILED,
  run: {
    turn: TURN_STATUS.FAILED,
    turnId: "d637f97a-b2e3-4f0c-87ce-e3f4051627b5",
    askedId: "fixture-alerts-asked",
    wroteId: "fixture-alerts-turn",
    failure: AGENT_FAILURE.SANDBOX,
    asked: "Email a workspace's admins when its usage passes 80% of its plan.",
    wrote: "Reading how the nightly billing job totals each workspace's usage.",
  },
};

export function fixtureAlertsTranscript(
  startedAt: number,
  starter: { readonly userId: string; readonly name: string },
): AppTranscript {
  return endedTranscript(ALERTS_ENDED, startedAt, starter);
}

function endedTranscript(
  { title, status, run }: EndedAgent,
  startedAt: number,
  starter: { readonly userId: string; readonly name: string },
): AppTranscript {
  const messages: readonly AgentTranscriptMessage[] =
    run === undefined
      ? []
      : [
          {
            id: run.askedId,
            role: MESSAGE_ROLE.USER,
            parts: [{ type: "text", text: run.asked }],
            sentAt: startedAt,
            sentBy: { kind: AGENT_SENDER.MEMBER, userId: starter.userId, name: starter.name },
          },
          {
            id: run.wroteId,
            role: MESSAGE_ROLE.ASSISTANT,
            parts: [{ type: "step-start" }, { type: "text", text: run.wrote }],
            startedAt: startedAt + MINUTE,
            finishedAt: startedAt + 4 * MINUTE,
          },
        ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: {
      status,
      runStartedAt: startedAt,
      title,
      caughtUp: true,
      ...(run?.failure === undefined ? undefined : { failureReason: run.failure }),
    },
    pages: 1,
  };
}
