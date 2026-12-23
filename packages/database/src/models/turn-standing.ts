import { TURN_STATUS } from "@repo/wire";
import { and, eq, isNotNull, isNull, or, type SQLWrapper } from "drizzle-orm";
import { turns } from "../schemas/storage.js";

interface TurnColumns {
  readonly status: SQLWrapper;
  readonly startedAt: SQLWrapper;
}

export interface TurnStanding {
  readonly status: string;
  readonly startedAt: Date | null;
}

export function unstartedTurn() {
  return or(
    eq(turns.status, TURN_STATUS.QUEUED),
    and(eq(turns.status, TURN_STATUS.PAUSED), isNull(turns.startedAt)),
  );
}

export function startedTurn(table: TurnColumns = turns) {
  return or(
    eq(table.status, TURN_STATUS.RUNNING),
    and(eq(table.status, TURN_STATUS.PAUSED), isNotNull(table.startedAt)),
  );
}

export function turnUnstarted(turn: TurnStanding): boolean {
  return (
    turn.status === TURN_STATUS.QUEUED ||
    (turn.status === TURN_STATUS.PAUSED && turn.startedAt === null)
  );
}

export function turnStarted(turn: TurnStanding): boolean {
  return (
    turn.status === TURN_STATUS.RUNNING ||
    (turn.status === TURN_STATUS.PAUSED && turn.startedAt !== null)
  );
}
