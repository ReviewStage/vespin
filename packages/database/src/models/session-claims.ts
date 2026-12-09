import { and, eq, lte } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { sessionClaimTable } from "../schemas/session-claim.js";

type ClaimEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const claimOne = SqlSchema.findAll({
  Request: Schema.Struct({
    sessionId: Schema.String,
    holder: Schema.String,
    now: Schema.Date,
    heldUntil: Schema.Date,
  }),
  Result: Schema.Struct({ holder: Schema.String }),
  execute: ({ sessionId, holder, now, heldUntil }) =>
    Database.use((db) =>
      db
        .insert(sessionClaimTable)
        .values({ sessionId, holder, heldUntil })
        .onConflictDoUpdate({
          target: sessionClaimTable.sessionId,
          set: { holder, heldUntil },
          setWhere: lte(sessionClaimTable.heldUntil, now),
        })
        .returning({ holder: sessionClaimTable.holder }),
    ),
});

const releaseOne = SqlSchema.void({
  Request: Schema.Struct({ sessionId: Schema.String, holder: Schema.String }),
  execute: ({ sessionId, holder }) =>
    Database.use((db) =>
      db
        .delete(sessionClaimTable)
        .where(
          and(eq(sessionClaimTable.sessionId, sessionId), eq(sessionClaimTable.holder, holder)),
        ),
    ),
});

export function claimSession(
  sessionId: string,
  holder: string,
  now: Date,
  heldUntil: Date,
): ClaimEffect<boolean> {
  return Effect.map(claimOne({ sessionId, holder, now, heldUntil }), (rows) =>
    rows.some((row) => row.holder === holder),
  );
}

export function releaseSessionClaim(sessionId: string, holder: string): ClaimEffect<void> {
  return releaseOne({ sessionId, holder });
}
