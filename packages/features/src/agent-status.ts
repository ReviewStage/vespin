import { TURN_STATUS, TURN_UNFINISHED, type TurnStatus } from "@repo/wire";
import { BOOT_PHASE, type BootPhase, bootHolds } from "./agent-boot.js";
import { AGENT_STATUS, type AgentStatus, type AgentTurn, turnStatusOfWord } from "./agent-wire.js";

export const STARTING_GRACE_MILLIS = 5 * 60 * 1000;

const STATUS_OF_TURN = {
  [TURN_STATUS.QUEUED]: AGENT_STATUS.RUNNING,
  [TURN_STATUS.RUNNING]: AGENT_STATUS.RUNNING,
  [TURN_STATUS.PAUSED]: AGENT_STATUS.RUNNING,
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

export function agentAtWork(status: AgentStatus): boolean {
  return status === AGENT_STATUS.STARTING || status === AGENT_STATUS.RUNNING;
}

export function agentAtWorkPastBoot(
  status: AgentStatus,
  boot: BootPhase | null | undefined,
): boolean {
  return status === AGENT_STATUS.RUNNING || (status === AGENT_STATUS.STARTING && !bootHolds(boot));
}

export function turnUnderWay(agent: TurnStanding): boolean {
  return agent.status === AGENT_STATUS.RUNNING && agent.stoppable !== false;
}

export function offersStop(agent: TurnStanding): boolean {
  return turnUnderWay(agent);
}

export interface BootStanding {
  readonly status: AgentStatus;
  readonly turnId: string | null;
  readonly boot: BootPhase | null | undefined;
  readonly read: boolean;
}

export function firstBootUnread(agent: BootStanding): boolean {
  return !agent.read && agent.status === AGENT_STATUS.STARTING && agent.turnId === null;
}

export function agentBooting(agent: BootStanding): boolean {
  return firstBootUnread(agent) || bootHolds(agent.boot);
}

export function queuedMayGoNow(agent: BootStanding): boolean {
  return !agentBooting(agent);
}

export function turnStoppable(turn: StatusTurn | undefined): boolean {
  return (
    (turn?.status === TURN_STATUS.RUNNING || turn?.status === TURN_STATUS.PAUSED) &&
    !turn.cancelRequested
  );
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

const UNFINISHED_TURN_STATUSES: ReadonlySet<TurnStatus> = new Set(TURN_UNFINISHED);

export function turnOpen(turn: Pick<AgentTurn, "status">): boolean {
  return UNFINISHED_TURN_STATUSES.has(turn.status);
}

export function heldForDevice(
  turn: Pick<AgentTurn, "waitsOnDevice" | "stopAsked"> | undefined,
): boolean {
  return turn?.waitsOnDevice === true && turn.stopAsked !== true;
}

export interface UsageHold {
  readonly resetsAt: number;
  readonly onCap: boolean;
}

export function usageHoldOf(turn: AgentTurn | undefined): UsageHold | undefined {
  if (
    turn?.waitsUntil === undefined ||
    turn.stopAsked === true ||
    !turnOpen(turn) ||
    heldForDevice(turn)
  ) {
    return undefined;
  }

  return { resetsAt: turn.waitsUntil, onCap: turn.waitsOnCap === true };
}

export function turnHeld(turn: AgentTurn | undefined): boolean {
  return heldForDevice(turn) || usageHoldOf(turn) !== undefined;
}

export function agentWorking(agent: {
  readonly status: AgentStatus;
  readonly turn?: AgentTurn | undefined;
}): boolean {
  return agentAtWork(agent.status) && !turnHeld(agent.turn);
}

export function newerTurn(
  a: AgentTurn | undefined,
  b: AgentTurn | undefined,
): AgentTurn | undefined {
  if (a === undefined || b === undefined) return a ?? b;

  if (a.queuedAt !== b.queuedAt) return a.queuedAt > b.queuedAt ? a : b;

  return b.id > a.id ? b : a;
}
