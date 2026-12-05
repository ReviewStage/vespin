import { AGENT_CALL_FAILURE } from "./agent-view.js";
import { FAILURE_FACT, type FailureFacts } from "./failure-facts.js";
import { TASKS_READ } from "./tasks-view.js";

export function agentGoneFacts(cause: FailureFacts | undefined): FailureFacts {
  return { ...cause, _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: AGENT_CALL_FAILURE.NOT_FOUND };
}

export function isAgentGone(cause: FailureFacts | undefined): boolean {
  return (
    cause?._tag === FAILURE_FACT.HOSTED_REFUSED && cause.refusal === AGENT_CALL_FAILURE.NOT_FOUND
  );
}

export const SHOWN_AGENT = {
  SHOWN: "shown",
  READING: "reading",
  UNREAD: "unread",
} as const;

export type ShownAgentStanding = (typeof SHOWN_AGENT)[keyof typeof SHOWN_AGENT];

type TasksReadStatus = (typeof TASKS_READ)[keyof typeof TASKS_READ];

export interface OwnAgentRead<Agent> {
  readonly asked: boolean;
  readonly running: boolean;
  readonly answered: boolean;
  readonly failed: boolean;
  readonly agent: Agent | undefined;
}

export interface ShownAgentReading<Agent> {
  readonly agent: Agent | undefined;
  readonly standing: ShownAgentStanding;
  readonly settled: boolean;
}

export function shownAgentRead<Agent>(
  listed: Agent | undefined,
  list: TasksReadStatus,
  own: OwnAgentRead<Agent>,
): ShownAgentReading<Agent> {
  const agent = listed ?? own.agent;
  const listAnswered = list === TASKS_READ.READY || list === TASKS_READ.FAILED;

  if (agent !== undefined) return { agent, standing: SHOWN_AGENT.SHOWN, settled: true };

  const listRead = list === TASKS_READ.READY;
  const ownEnded = !own.running && (own.answered || own.failed || (listRead && !own.asked));
  const standing = listAnswered && ownEnded ? SHOWN_AGENT.UNREAD : SHOWN_AGENT.READING;

  const settled = listRead
    ? !own.asked || own.answered || own.failed
    : list === TASKS_READ.FAILED && own.answered;

  return { agent, standing, settled };
}
