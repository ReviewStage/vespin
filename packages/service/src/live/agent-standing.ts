import { queryBuilder } from "@repo/database/core/query";
import { lastSettledTurnAt } from "@repo/database/models/message-reads";
import { turns } from "@repo/database/schemas/storage";
import { desc, eq, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { TURN_FAILURE } from "../core.js";

/**
 * agent-standing.ts -- what a coding agent's status is read from: its newest turn.
 *
 * The newest turn is the same rule the held reads read an agent by
 * (`message-reads.ts`'s `findLatestTurns`), as a fragment a live statement
 * joins beside the agent's own row; why it failed is read from it by
 * `coder-host/status.ts`'s `failureWordOf`, beside the TS rule it mirrors.
 * Nothing here reads the clock: the status itself, which turns on it, is
 * the reader's to read (`@repo/features/agent-status`).
 */

/** The newest turn of the conversation named, by the order turns were queued, as a lateral subquery under `name`. */
export function latestTurnOf(conversationId: SQLWrapper, name: string) {
  return queryBuilder
    .select({
      id: turns.id,
      status: turns.status,
      failure: turns.failure,
      failureDetail: turns.failureDetail,
      cancelRequestedAt: turns.cancelRequestedAt,
      queuedAt: turns.queuedAt,
      startedAt: turns.startedAt,
      settledAt: turns.settledAt,
      leaseUntil: turns.leaseUntil,
      waitsUntil: turns.waitsUntil,
    })
    .from(turns)
    .where(eq(turns.conversationId, sql`${conversationId}`))
    .orderBy(desc(turns.queuedAt), desc(turns.id))
    .limit(1)
    .as(name);
}

/** The latest turn as `latestTurnOf` names it. */
type LatestTurn = ReturnType<typeof latestTurnOf>;

/** When the newest turn to end in the conversation named ended, or null, as `lastSettledTurnsOfReached` reads it: what the list reads an agent's activity from. */
export function lastSettledAtIn(conversationId: SQLWrapper): SQL<Date | null> {
  return lastSettledTurnAt(sql`${conversationId}`);
}

/** Whether the newest turn failed because its session ended for good; null where no turn stands. Read by the status rule of a desktop released before the turn record alone (`@repo/features/task-list-live`). */
export function sessionEndedOf(latest: LatestTurn): SQL<boolean | null> {
  return sql<boolean | null>`${latest.failure} = ${TURN_FAILURE.SESSION_ENDED}`;
}
