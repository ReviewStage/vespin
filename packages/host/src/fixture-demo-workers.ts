import { agentAtWork } from "@repo/features/agent-status";
import {
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentStatus,
  type AgentSummary,
  type AgentTranscriptMessage,
  type AgentTurn,
  TURN_ENDING,
} from "@repo/features/agent-wire";
import { MESSAGE_ROLE, TURN_STATUS } from "@repo/wire";
import type { AppTranscript } from "./app-state.js";
import { DEMO_ONLY_REPLY, DEMO_REPLY_AFTER_MS } from "./fixture-demo.js";

const WORKER_EVENT = {
  STOP: "stop",
  SEND: "send",
} as const;

type WorkerEvent =
  | { readonly kind: typeof WORKER_EVENT.STOP; readonly agentId: string; readonly at: number }
  | {
      readonly kind: typeof WORKER_EVENT.SEND;
      readonly agentId: string;
      readonly clientKey: string;
      readonly text: string;
      readonly at: number;
      readonly replied: boolean;
    };

interface Sender {
  readonly userId: string;
  readonly name: string;
}

interface Standing {
  readonly status: AgentStatus;
  readonly turn: AgentTurn | undefined;
  readonly messages: readonly AgentTranscriptMessage[];
}

let events: readonly WorkerEvent[] = [];

export function demoWorkerStopped(agentId: string, at: number): void {
  events = [...events, { kind: WORKER_EVENT.STOP, agentId, at }];
}

export function demoWorkerSent(
  sent: { readonly agentId: string; readonly clientKey: string; readonly text: string },
  at: number,
): void {
  if (events.some((each) => each.kind === WORKER_EVENT.SEND && each.clientKey === sent.clientKey)) {
    return;
  }

  events = [...events, { kind: WORKER_EVENT.SEND, ...sent, at, replied: false }];
}

export function demoWorkerReplyLands(clientKey: string): void {
  const at = events.findIndex(
    (each) => each.kind === WORKER_EVENT.SEND && each.clientKey === clientKey,
  );

  const sent = events[at];

  if (sent === undefined) return;

  const stopped = events
    .slice(at + 1)
    .some((each) => each.kind === WORKER_EVENT.STOP && each.agentId === sent.agentId);

  if (stopped) return;

  events = events.map((each) =>
    each.kind === WORKER_EVENT.SEND && each.clientKey === clientKey
      ? { ...each, replied: true }
      : each,
  );
}

function stoppedTurn(messages: readonly AgentTranscriptMessage[], at: number) {
  const open = messages.findLastIndex(
    (message) => message.role === MESSAGE_ROLE.ASSISTANT && message.finishedAt === undefined,
  );

  return messages.map((message, index) =>
    index === open ? { ...message, finishedAt: at, ending: TURN_ENDING.STOPPED } : message,
  );
}

function asked(event: Extract<WorkerEvent, { kind: "send" }>, sender: Sender) {
  return {
    id: event.clientKey,
    clientId: event.clientKey,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: event.text }],
    sentAt: event.at,
    sentBy: { kind: AGENT_SENDER.MEMBER, userId: sender.userId, name: sender.name },
  } satisfies AgentTranscriptMessage;
}

function replied(event: Extract<WorkerEvent, { kind: "send" }>) {
  return {
    id: `${event.clientKey}-reply`,
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [{ type: "step-start" }, { type: "text", text: DEMO_ONLY_REPLY }],
    startedAt: event.at,
    finishedAt: event.at + DEMO_REPLY_AFTER_MS,
  } satisfies AgentTranscriptMessage;
}

function stood(standing: Standing, event: WorkerEvent, sender: Sender): Standing {
  const working = agentAtWork(standing.status);

  if (event.kind === WORKER_EVENT.STOP) {
    if (!working) return standing;

    return {
      status: AGENT_STATUS.CANCELED,
      turn:
        standing.turn === undefined
          ? undefined
          : { ...standing.turn, status: TURN_STATUS.CANCELED },
      messages: stoppedTurn(standing.messages, event.at),
    };
  }

  const messages = [
    ...standing.messages,
    asked(event, sender),
    ...(event.replied ? [replied(event)] : []),
  ];

  if (working) return { ...standing, messages };

  return {
    status: event.replied ? AGENT_STATUS.COMPLETED : AGENT_STATUS.RUNNING,
    turn: {
      id: event.clientKey,
      queuedAt: event.at,
      status: event.replied ? TURN_STATUS.SETTLED : TURN_STATUS.RUNNING,
    },
    messages,
  };
}

const NO_SENDER: Sender = { userId: "", name: "" };

function standingOf(agentId: string, start: Standing, sender: Sender): Standing {
  return events
    .filter((each) => each.agentId === agentId)
    .reduce((standing, event) => stood(standing, event, sender), start);
}

export function demoWorkerAgent<Agent extends AgentSummary>(agent: Agent): Agent {
  if (!events.some((each) => each.agentId === agent.id)) return agent;
  const start = { status: agent.status, turn: agent.turn, messages: [] };
  const { status, turn } = standingOf(agent.id, start, NO_SENDER);

  return { ...agent, status, ...(turn === undefined ? undefined : { turnId: turn.id, turn }) };
}

export function demoWorkerTranscript(
  agentId: string,
  rows: AppTranscript,
  sender: Sender,
): AppTranscript {
  const { word } = rows;

  if (word === undefined || !events.some((each) => each.agentId === agentId)) return rows;
  const start = { status: word.status, turn: undefined, messages: rows.messages };
  const { status, messages } = standingOf(agentId, start, sender);

  return { ...rows, messages, cursor: `${messages.length}:0`, word: { ...word, status } };
}

export function demoWorkerEvents(): readonly unknown[] {
  return events;
}
