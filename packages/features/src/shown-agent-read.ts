/**
 * shown-agent-read.ts -- where a page's read of one agent stands: named by the task list or by its own read, still being read, or read without it, so a page never stands on reading with no read behind it.
 */

import { AGENT_CALL_FAILURE } from "./agent-view.js";
import { FAILURE_FACT, type FailureFacts } from "./failure-facts.js";
import { TASKS_READ } from "./tasks-view.js";

/** What failed beneath an agent's own read the service answered not found, deleted or out of the account's reach, with the facts it carried where it carried any. */
export function agentGoneFacts(cause: FailureFacts | undefined): FailureFacts {
  return { ...cause, _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: AGENT_CALL_FAILURE.NOT_FOUND };
}

/** Whether what failed beneath an agent's own read is the service no longer finding it (`agentGoneFacts`), an answer without the agent rather than a read that may yet name it. */
export function isAgentGone(cause: FailureFacts | undefined): boolean {
  return (
    cause?._tag === FAILURE_FACT.HOSTED_REFUSED && cause.refusal === AGENT_CALL_FAILURE.NOT_FOUND
  );
}

/** Where a page's read of its agent stands. */
export const SHOWN_AGENT = {
  /** Named, by the list or by its own read. */
  SHOWN: "shown",
  /** The list or the agent's own read is still on its way. */
  READING: "reading",
  /** Every read that could name it answered without it, or failed, so nothing reads it again until a retry. */
  UNREAD: "unread",
} as const;

export type ShownAgentStanding = (typeof SHOWN_AGENT)[keyof typeof SHOWN_AGENT];

/** How far the task list's read has come. */
type TasksReadStatus = (typeof TASKS_READ)[keyof typeof TASKS_READ];

/** The agent's own read by its id, as the page asked it: whether it is asked at all, and how it answered. */
export interface OwnAgentRead<Agent> {
  /** Whether the read may run: only once the list answered without the agent. */
  readonly asked: boolean;
  /** Whether it runs now, its first read or a retry. */
  readonly running: boolean;
  /** Whether its last read answered, the agent named or not. */
  readonly answered: boolean;
  /** Whether its last read failed with no answer. */
  readonly failed: boolean;
  /** The agent it named; none until it answers, or where it answered without it. */
  readonly agent: Agent | undefined;
}

/** The agent a page draws, where its read stands, and whether that is settled enough to choose the page's conduct by. */
export interface ShownAgentReading<Agent> {
  readonly agent: Agent | undefined;
  readonly standing: ShownAgentStanding;
  /**
   * Whether the page may choose its conduct, such as a Manager's chat in
   * place of a transcript, without the agent: the list read it without it,
   * or the agent's own read answered without it. Note that a failed list
   * with a failed own read settles nothing, since the list's retry may yet
   * name the agent a Manager, though it stands UNREAD.
   */
  readonly settled: boolean;
}

/**
 * Where one agent's read stands, from the task list and the agent's own
 * read: SHOWN once either names it; READING while the list has not
 * answered or the own read runs, a retry among it; and UNREAD once the own
 * read answered without it or failed, or could not be asked once the list
 * read without it, so a page offers Try again rather than a reading row
 * nothing ends.
 */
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

  // Note that a retry running unsettles nothing, so a page that chose its conduct keeps it while it reads again.
  const settled = listRead
    ? !own.asked || own.answered || own.failed
    : list === TASKS_READ.FAILED && own.answered;

  return { agent, standing, settled };
}
