import { randomUUID } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { Clock, Data, Duration, Effect, Option, Schema, type Scope } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { sessionClaimTable } from "../schemas/session-claim.js";

export const SESSION_CLAIM = {
  HOLD: Duration.seconds(60),
  RENEW: Duration.seconds(20),
  WAIT: Duration.minutes(2),
  POLL: Duration.millis(250),
} as const;

export class SessionClaimLost extends Data.TaggedError("SessionClaimLost")<{
  readonly sessionId: string;
}> {}

export class SessionClaimBusy extends Data.TaggedError("SessionClaimBusy")<{
  readonly sessionId: string;
}> {}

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

const renewOne = SqlSchema.findAll({
  Request: Schema.Struct({
    sessionId: Schema.String,
    holder: Schema.String,
    heldUntil: Schema.Date,
  }),
  Result: Schema.Struct({ holder: Schema.String }),
  execute: ({ sessionId, holder, heldUntil }) =>
    Database.use((db) =>
      db
        .update(sessionClaimTable)
        .set({ heldUntil })
        .where(
          and(eq(sessionClaimTable.sessionId, sessionId), eq(sessionClaimTable.holder, holder)),
        )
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

const evictOne = SqlSchema.void({
  Request: Schema.String,
  execute: (sessionId) =>
    Database.use((db) =>
      db.delete(sessionClaimTable).where(eq(sessionClaimTable.sessionId, sessionId)),
    ),
});

export function evictSessionClaim(
  sessionId: string,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return evictOne(sessionId);
}

const heldUntilFrom = (now: number) => new Date(now + Duration.toMillis(SESSION_CLAIM.HOLD));

const claimedNow = (sessionId: string, holder: string) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    Effect.map(
      claimOne({ sessionId, holder, now: new Date(now), heldUntil: heldUntilFrom(now) }),
      (rows) => rows.some((row) => row.holder === holder),
    ),
  );

const claimedWithin = (sessionId: string, holder: string, wait: Duration.Duration) =>
  Effect.gen(function* () {
    const giveUpAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(wait);

    while (!(yield* claimedNow(sessionId, holder))) {
      if ((yield* Clock.currentTimeMillis) >= giveUpAt) {
        return yield* new SessionClaimBusy({ sessionId });
      }

      yield* Effect.sleep(SESSION_CLAIM.POLL);
    }
  });

const renewed = (sessionId: string, holder: string, now: number) =>
  renewOne({ sessionId, holder, heldUntil: heldUntilFrom(now) }).pipe(
    Effect.map((rows) => Option.some(rows.length > 0)),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a session claim was not renewed: ${failure._tag}`),
        Option.none<boolean>(),
      ),
    ),
  );

const keptWhileHeld = (sessionId: string, holder: string) =>
  Effect.gen(function* () {
    let renewedAt = yield* Clock.currentTimeMillis;

    while (true) {
      yield* Effect.sleep(SESSION_CLAIM.RENEW);
      const now = yield* Clock.currentTimeMillis;
      const answer = yield* renewed(sessionId, holder, now);

      if (Option.isSome(answer) && answer.value) {
        renewedAt = now;
      } else if (
        Option.isSome(answer) ||
        now >= renewedAt + Duration.toMillis(SESSION_CLAIM.HOLD)
      ) {
        return yield* new SessionClaimLost({ sessionId });
      }
    }
  });

const letGo = (sessionId: string, holder: string) =>
  releaseOne({ sessionId, holder }).pipe(
    Effect.catch((failure) => Effect.logWarning(`a session claim was not let go: ${failure._tag}`)),
  );

export function withSessionClaim<A, E, R>(
  sessionId: string,
  held: Effect.Effect<A, E, R>,
  wait: Duration.Duration = SESSION_CLAIM.WAIT,
): Effect.Effect<
  A,
  E | SessionClaimBusy | SessionClaimLost | StoreFailure,
  Exclude<R, Scope.Scope> | DatabaseServices
> {
  return Effect.scoped(
    Effect.gen(function* () {
      const holder = randomUUID();
      yield* Effect.addFinalizer(() => letGo(sessionId, holder));
      yield* claimedWithin(sessionId, holder, wait);

      return yield* Effect.raceFirst(held, keptWhileHeld(sessionId, holder));
    }),
  );
}
