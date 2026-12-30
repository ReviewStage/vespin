import { UNSETTLED_BOOT_PHASES } from "@repo/features/agent-boot";
import { TURN_OPEN, TURN_STATUS } from "@repo/wire";
import {
  and,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  not,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { queryBuilder } from "../core/query.js";
import { literal } from "../schemas/_helpers.js";
import { agentTable } from "../schemas/agent.js";
import { agentBootTable } from "../schemas/agent-boot.js";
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
    eq(table.status, literal(TURN_STATUS.RUNNING)),
    and(eq(table.status, literal(TURN_STATUS.PAUSED)), isNotNull(table.startedAt)),
  );
}

export function hasStartedTurn(conversationId: SQLWrapper): SQL {
  const started = queryBuilder
    .select({ conversationId: turns.conversationId })
    .from(turns)
    .where(startedTurn());

  return sql`${conversationId} = any(array(${started}))`;
}

export function agentAtWork(): SQL {
  const hasTurn = (standing?: SQL) =>
    exists(
      queryBuilder
        .select({ id: turns.id })
        .from(turns)
        .where(and(eq(turns.conversationId, agentTable.conversationId), standing)),
    );

  const booting = exists(
    queryBuilder
      .select({ agentId: agentBootTable.agentId })
      .from(agentBootTable)
      .where(
        and(
          eq(agentBootTable.agentId, agentTable.id),
          inArray(agentBootTable.phase, UNSETTLED_BOOT_PHASES),
        ),
      ),
  );

  return sql`(${hasTurn(inArray(turns.status, TURN_OPEN))} or (${not(hasTurn())} and ${booting}))`;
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
