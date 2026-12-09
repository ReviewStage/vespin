import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { claimSession, releaseSessionClaim } from "@repo/database/models/session-claims";
import { failureKind } from "@repo/runtime/effect";
import { Clock, Data, Duration, Effect, Option } from "effect";

export const SESSION_CLAIM = {
  HOLD: Duration.minutes(5),
  WAIT: Duration.minutes(2),
  POLL: Duration.millis(250),
} as const;

export class SessionClaimBusy extends Data.TaggedError("SessionClaimBusy") {}

const claimedNow = (sessionId: string, holder: string) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    claimSession(
      sessionId,
      holder,
      new Date(now),
      new Date(now + Duration.toMillis(SESSION_CLAIM.HOLD)),
    ),
  );

const claimWithin = (
  sessionId: string,
  holder: string,
  wait: Duration.Duration,
  restore: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const startedAt = yield* Clock.currentTimeMillis;

    while (!(yield* claimedNow(sessionId, holder))) {
      if ((yield* Clock.currentTimeMillis) - startedAt >= Duration.toMillis(wait)) {
        return yield* new SessionClaimBusy();
      }

      yield* restore(Effect.sleep(SESSION_CLAIM.POLL));
    }
  });

const letGo = (sessionId: string, holder: string) =>
  releaseSessionClaim(sessionId, holder).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a session claim was not let go: ${failureKind(failure)}`),
    ),
  );

export const holdingSession = <A, E, R>(
  sessionId: string,
  body: Effect.Effect<A, E, R>,
  wait: Duration.Duration = SESSION_CLAIM.WAIT,
): Effect.Effect<A, E | SessionClaimBusy | StoreFailure, R | DatabaseServices> =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const holder = randomUUID();
      yield* claimWithin(sessionId, holder, wait, restore);

      return yield* restore(body).pipe(Effect.ensuring(letGo(sessionId, holder)));
    }),
  );

export const holdingSessionIfFree = <A, E, R>(
  sessionId: string,
  body: Effect.Effect<A, E, R>,
): Effect.Effect<Option.Option<A>, E | StoreFailure, R | DatabaseServices> =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const holder = randomUUID();

      if (!(yield* claimedNow(sessionId, holder))) return Option.none<A>();

      return Option.some(yield* restore(body).pipe(Effect.ensuring(letGo(sessionId, holder))));
    }),
  );
