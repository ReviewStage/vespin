import { queryBuilder } from "@repo/database/core/query";
import { turns } from "@repo/database/schemas/storage";
import { desc, eq, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { TURN_FAILURE } from "../core.js";

export const LATEST_TURN_COLUMNS = {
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
  waitsOnCap: turns.waitsOnCap,
  waitsOnDevice: turns.waitsOnDevice,
};

export function latestTurnOf(conversationId: SQLWrapper, name: string) {
  return queryBuilder
    .select(LATEST_TURN_COLUMNS)
    .from(turns)
    .where(eq(turns.conversationId, sql`${conversationId}`))
    .orderBy(desc(turns.queuedAt), desc(turns.id))
    .limit(1)
    .as(name);
}

type LatestTurn = ReturnType<typeof latestTurnOf>;

export function sessionEndedOf(latest: LatestTurn): SQL<boolean | null> {
  return sql<boolean | null>`${latest.failure} = ${TURN_FAILURE.SESSION_ENDED}`;
}
