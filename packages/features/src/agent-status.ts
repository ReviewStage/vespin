import { TURN_OPEN, TURN_STATUS, type TurnStatus } from "@repo/wire";
import { BOOT_PHASE, type BootPhase, bootHolds } from "./agent-boot.js";
import { AGENT_STATUS, type AgentStatus, type AgentTurn, turnStatusOfWord } from "./agent-wire.js";

export const STARTING_GRACE_MILLIS = 5 * 60 * 1000;

const STATUS_OF_TURN = {
  [TURN_STATUS.QUEUED]: AGENT_STATUS.RUNNING,
  [TURN_STATUS.RUNNING]: AGENT_STATUS.RUNNING,
  [TURN_STATUS.SETTLED]: AGENT_STATUS.COMPLETED,
  [TURN_STATUS.CANCELED]: AGENT_STATUS.CANCELED,
  [TURN_STATUS.FAILED]: AGENT_STATUS.FAILED,
} as const satisfies Record<TurnStatus, AgentStatus>;

export interface StatusTurn {
  readonly status: string;
  readonly cancelRequested: boolean;
}

export interface StatusStart {
  readonly createdAt: number;
  readonly blank?: boolean | undefined;
  readonly boot?: BootPhase | null | undefined;
}

function bootSpeaks(boot: BootPhase | null | undefined): boolean {
  return boot !== null && boot !== undefined;
}

export interface StatusStanding extends StatusStart {
  readonly now: number;
}

export interface TurnStanding {
  readonly status: AgentStatus;
  readonly stoppable?: false | undefined;
}

/** Whether an agent is at work: starting, or running a turn, so it may still write and can be stopped. */
export function agentAtWork(status: AgentStatus): boolean {
  return status === AGENT_STATUS.STARTING || status === AGENT_STATUS.RUNNING;
}

/**
 * Whether an agent is at work past its boot: a turn queued or running, which
 * is watching whatever its boot's hand-off still says, or starting with no
 * boot holding its lines. Note that one whose first launch still boots is not,
 * because its queue holds what it is sent until the machine is up.
 */
export function agentAtWorkPastBoot(
  status: AgentStatus,
  boot: BootPhase | null | undefined,
): boolean {
  return status === AGENT_STATUS.RUNNING || (status === AGENT_STATUS.STARTING && !bootHolds(boot));
}

// Note that a booting agent has no turn to stop or steer yet, and one whose
// stop was asked has a turn that is ending, so neither offers Stop or steers.
export function turnUnderWay(agent: TurnStanding): boolean {
  return agent.status === AGENT_STATUS.RUNNING && agent.stoppable !== false;
}

export function offersStop(agent: TurnStanding): boolean {
  return turnUnderWay(agent);
}

export interface BootStanding {
  readonly status: AgentStatus;
  readonly turnId: string | null;
  /** The boot as the transcript's last page said it. */
  readonly boot: BootPhase | null | undefined;
  /** Whether a transcript page was read (or failed), so `boot` speaks. */
  readonly read: boolean;
}

// Note that before a page is read, a starting agent with no turn yet is taken
// as booting, since its page would say so.
export function firstBootUnread(agent: BootStanding): boolean {
  return !agent.read && agent.status === AGENT_STATUS.STARTING && agent.turnId === null;
}

export function agentBooting(agent: BootStanding): boolean {
  return firstBootUnread(agent) || bootHolds(agent.boot);
}

// Note that a queued message steered goes into the turn under way or as the
// next, so it may go whenever the agent is not booting, as the service refuses
// it only while the boot holds (`queue-change.ts`).
export function queuedMayGoNow(agent: BootStanding): boolean {
  return !agentBooting(agent);
}

export function turnStoppable(turn: StatusTurn | undefined): boolean {
  return turn?.status === TURN_STATUS.RUNNING && !turn.cancelRequested;
}

export function agentStatusOf(
  newest: StatusTurn | undefined,
  start: StatusStart,
  graceEnded: boolean,
): AgentStatus {
  if (newest === undefined && bootHolds(start.boot)) {
    return start.boot === BOOT_PHASE.FAILED ? AGENT_STATUS.FAILED : AGENT_STATUS.STARTING;
  }

  if (newest === undefined && start.blank === true) return AGENT_STATUS.COMPLETED;

  if (newest === undefined && start.boot === BOOT_PHASE.READY) return AGENT_STATUS.CANCELED;

  if (newest === undefined) return graceEnded ? AGENT_STATUS.FAILED : AGENT_STATUS.STARTING;

  return turnAgentStatus(newest);
}

export function startingGraceEnd(
  newest: StatusTurn | undefined,
  start: StatusStart,
): number | undefined {
  if (newest !== undefined || start.blank === true || bootSpeaks(start.boot)) return undefined;

  return start.createdAt + STARTING_GRACE_MILLIS + 1;
}

export function agentStatusAt(
  newest: StatusTurn | undefined,
  standing: StatusStanding,
): AgentStatus {
  const end = startingGraceEnd(newest, standing);

  return agentStatusOf(newest, standing, end !== undefined && standing.now >= end);
}

export function turnAgentStatus(turn: StatusTurn): AgentStatus {
  const status = STATUS_OF_TURN[turnStatusOfWord(turn.status)];

  return status === AGENT_STATUS.RUNNING && turn.cancelRequested ? AGENT_STATUS.CANCELED : status;
}

export function statusClockEdge(
  newest: StatusTurn | undefined,
  standing: StatusStanding,
): number | undefined {
  const end = startingGraceEnd(newest, standing);

  return end !== undefined && standing.now < end ? end : undefined;
}

const OPEN_TURN_STATUSES: ReadonlySet<TurnStatus> = new Set(TURN_OPEN);

export function turnOpen(turn: Pick<AgentTurn, "status">): boolean {
  return OPEN_TURN_STATUSES.has(turn.status);
}

export function newerTurn(
  a: AgentTurn | undefined,
  b: AgentTurn | undefined,
): AgentTurn | undefined {
  if (a === undefined || b === undefined) return a ?? b;

  if (a.queuedAt !== b.queuedAt) return a.queuedAt > b.queuedAt ? a : b;

  return b.id > a.id ? b : a;
}
