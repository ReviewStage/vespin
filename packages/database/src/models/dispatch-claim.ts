import { randomUUID } from "node:crypto";
import { cappedExponential } from "@repo/wire/effect";
import { and, eq } from "drizzle-orm";
import { Data, DateTime, Duration, Effect, Option, Schedule, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";
import { conversations } from "../schemas/storage.js";
import { InstantColumnSchema } from "./columns.js";

export const DISPATCH_CLAIM = {
  EXPIRY: Duration.minutes(1),
  WAIT: Duration.seconds(5),
  RECORD_RETRY: Duration.seconds(25),
  FIRST_RETRY: Duration.millis(50),
  LONGEST_RETRY: Duration.millis(400),
} as const;

const WAITER_STALE = Duration.seconds(2);

const CLAIM_WAIT_LOGGED = Duration.seconds(1);

export class DispatchClaimHeld extends Data.TaggedError("DispatchClaimHeld")<
  Record<never, never>
> {}

function claimRetry(bound: Duration.Duration) {
  return cappedExponential(DISPATCH_CLAIM.FIRST_RETRY, DISPATCH_CLAIM.LONGEST_RETRY).pipe(
    Schedule.upTo({ duration: bound }),
  );
}

const ConversationIdSchema = Schema.Struct({ conversationId: Schema.String });

const lockClaim = SqlSchema.findOneOption({
  Request: ConversationIdSchema,
  Result: Schema.Struct({
    claim: Schema.NullOr(Schema.String),
    claimedAt: Schema.NullOr(InstantColumnSchema),
  }),
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .select({ claim: conversations.dispatchClaim, claimedAt: conversations.dispatchClaimedAt })
        .from(conversations)
        .where(eq(conversations.id, conversationId))
        .for("update"),
    ),
});

const writeClaim = SqlSchema.void({
  Request: Schema.Struct({
    conversationId: Schema.String,
    claim: Schema.String,
    at: Schema.Date,
    line: Schema.NullOr(Schema.String),
  }),
  execute: ({ conversationId, claim, at, line }) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({ dispatchClaim: claim, dispatchClaimedAt: at, dispatchLine: line })
        .where(eq(conversations.id, conversationId)),
    ),
});

const clearClaim = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, claim: Schema.String }),
  execute: ({ conversationId, claim }) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({ dispatchClaim: null, dispatchClaimedAt: null, dispatchLine: null })
        .where(and(eq(conversations.id, conversationId), eq(conversations.dispatchClaim, claim))),
    ),
});

const PLACE_KEY = "dispatch-waiter-place";

const waitersKey = (conversationId: string) => `dispatch-waiters:${conversationId}`;

const newPlace = Redis.use((redis) => redis.use((client) => client.incr(PLACE_KEY)));

const waiterStandsAhead = (conversationId: string, place: number) =>
  Redis.use((redis) =>
    Effect.map(
      redis.use((client) =>
        client
          .multi()
          .hsetex(
            waitersKey(conversationId),
            { expiration: { px: Duration.toMillis(WAITER_STALE) } },
            { [place]: 1 },
          )
          .hkeys(waitersKey(conversationId))
          .exec(),
      ),
      ([, places]) => places.some((other) => Number(other) < place),
    ),
  );

const removeWaiter = (conversationId: string, place: number) =>
  Redis.use((redis) =>
    redis.use((client) => client.hdel(waitersKey(conversationId), String(place))),
  ).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a dispatch waiter was left to expire: ${failure.message}`),
    ),
  );

function claimLive(claimedAt: Date, now: Date): boolean {
  return now.getTime() - claimedAt.getTime() < Duration.toMillis(DISPATCH_CLAIM.EXPIRY);
}

const claimStanding = /* @__PURE__ */ Effect.fnUntraced(function* (
  conversationId: string,
  row: Option.Option<{ readonly claim: string | null; readonly claimedAt: Date | null }>,
) {
  if (Option.isNone(row) || row.value.claim === null || row.value.claimedAt === null) return false;

  if (claimLive(row.value.claimedAt, yield* DateTime.nowAsDate)) return true;
  yield* Effect.logWarning("a dispatch claim past its expiry was taken over", {
    conversationId,
    claimedAt: row.value.claimedAt.toISOString(),
  });

  return false;
});

export const dispatchClaimStands = /* @__PURE__ */ Effect.fnUntraced(function* (
  conversationId: string,
): Effect.fn.Return<boolean, StoreFailure, DatabaseServices> {
  const row = yield* lockClaim({ conversationId });

  return yield* claimStanding(conversationId, row);
});

export const takeDispatchClaim = /* @__PURE__ */ Effect.fnUntraced(function* (
  conversationId: string,
  line?: string,
): Effect.fn.Return<string, StoreFailure, DatabaseServices> {
  const claim = randomUUID();
  yield* writeClaim({ conversationId, claim, at: yield* DateTime.nowAsDate, line: line ?? null });

  return claim;
});

export function claimExpiredBefore(now: Date): Date {
  return new Date(now.getTime() - Duration.toMillis(DISPATCH_CLAIM.EXPIRY));
}

export function recordedWithinExpiry<A, E, R>(
  record: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> {
  return Effect.retry(
    record.pipe(
      Effect.tapError(() => Effect.logWarning("a hand-over's record failed, trying it again")),
    ),
    { schedule: claimRetry(DISPATCH_CLAIM.RECORD_RETRY) },
  );
}

export function releaseDispatchClaim(
  conversationId: string,
  claim: string,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return clearClaim({ conversationId, claim });
}

export function waitingOutDispatchClaim<A, E, R>(
  conversationId: string,
  attempt: Effect.Effect<A, E | DispatchClaimHeld, R>,
  bound: Duration.Duration = DISPATCH_CLAIM.WAIT,
): Effect.Effect<A, E | DispatchClaimHeld | StoreFailure, R | DatabaseServices> {
  return Effect.gen(function* () {
    const place = yield* newPlace;

    const inTurn = Effect.flatMap(waiterStandsAhead(conversationId, place), (ahead) =>
      ahead ? Effect.fail(new DispatchClaimHeld()) : attempt,
    );

    const [waited, exit] = yield* Effect.retry(inTurn, {
      schedule: claimRetry(bound),
      while: (failure) => failure instanceof DispatchClaimHeld,
    }).pipe(Effect.ensuring(removeWaiter(conversationId, place)), Effect.exit, Effect.timed);

    if (Duration.isGreaterThanOrEqualTo(waited, CLAIM_WAIT_LOGGED)) {
      yield* Effect.logInfo("a write waited for its conversation's dispatch claim", {
        conversationId,
        waitedMs: Duration.toMillis(waited),
      });
    }

    return yield* exit;
  });
}

export function underDispatchClaim<A, E, R>(
  conversationId: string,
  work: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | DispatchClaimHeld | StoreFailure, R | DatabaseServices> {
  return Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const claim = yield* waitingOutDispatchClaim(
      conversationId,
      client.withTransaction(
        Effect.gen(function* () {
          if (yield* dispatchClaimStands(conversationId)) {
            return yield* new DispatchClaimHeld();
          }

          return yield* takeDispatchClaim(conversationId);
        }),
      ),
    );

    return yield* work.pipe(
      Effect.ensuring(Effect.ignore(releaseDispatchClaim(conversationId, claim))),
    );
  });
}
