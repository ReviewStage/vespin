import { randomUUID } from "node:crypto";
import { Clock, Data, Duration, Effect, Option, type Scope } from "effect";
import { Redis, type RedisFailure } from "../core/redis.js";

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

export const sessionClaimKey = (sessionId: string) => `session-claim:${sessionId}`;

const lockOf = (sessionId: string, holder: string) =>
  Effect.map(Redis, (redis) =>
    redis.lock({
      id: sessionClaimKey(sessionId),
      lease: Duration.toMillis(SESSION_CLAIM.HOLD),
      uuid: holder,
      retry: { attempts: 1, delay: 0 },
    }),
  );

export function evictSessionClaim(sessionId: string): Effect.Effect<void, RedisFailure, Redis> {
  return Redis.use((redis) =>
    Effect.asVoid(redis.use((client) => client.del(sessionClaimKey(sessionId)))),
  );
}

const claimedNow = (sessionId: string, holder: string) =>
  Effect.flatMap(lockOf(sessionId, holder), (lock) =>
    Effect.uninterruptible(lock.acquire({ uuid: holder })),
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

const renewed = (sessionId: string, holder: string, elapsed: Duration.Duration) =>
  Effect.flatMap(lockOf(sessionId, holder), (lock) =>
    lock.extend(Duration.toMillis(Duration.seconds(Math.round(Duration.toSeconds(elapsed))))),
  ).pipe(
    Effect.map(Option.some),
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
      const answer = yield* renewed(sessionId, holder, Duration.millis(now - renewedAt));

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
  Effect.flatMap(lockOf(sessionId, holder), (lock) => lock.release).pipe(
    Effect.catch((failure) => Effect.logWarning(`a session claim was not let go: ${failure._tag}`)),
  );

export function withSessionClaim<A, E, R>(
  sessionId: string,
  held: Effect.Effect<A, E, R>,
  wait: Duration.Duration = SESSION_CLAIM.WAIT,
): Effect.Effect<
  A,
  E | SessionClaimBusy | SessionClaimLost | RedisFailure,
  Exclude<R, Scope.Scope> | Redis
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
