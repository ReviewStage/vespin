import { queryBuilder } from "@repo/database/core/query";
import { lastMessagedByReaderAt, lastSettledTurnAt } from "@repo/database/models/message-reads";
import { turns } from "@repo/database/schemas/storage";
import { desc, eq, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { TURN_FAILURE } from "../core.js";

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
      waitsOnCap: turns.waitsOnCap,
      waitsOnDevice: turns.waitsOnDevice,
    })
    .from(turns)
    .where(eq(turns.conversationId, sql`${conversationId}`))
    .orderBy(desc(turns.queuedAt), desc(turns.id))
    .limit(1)
    .as(name);
}

type LatestTurn = ReturnType<typeof latestTurnOf>;

export function lastSettledAtIn(conversationId: SQLWrapper): SQL<Date | null> {
  return lastSettledTurnAt(sql`${conversationId}`);
}

export function readerMessagedAtIn(conversationId: SQLWrapper, userId: string): SQL<Date | null> {
  return lastMessagedByReaderAt(sql`${conversationId}`, userId);
}

export function sessionEndedOf(latest: LatestTurn): SQL<boolean | null> {
  return sql<boolean | null>`${latest.failure} = ${TURN_FAILURE.SESSION_ENDED}`;
}
