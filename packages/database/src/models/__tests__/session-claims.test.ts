import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Deferred, Duration, Effect, Exit, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { Redis } from "../../core/redis.js";
import {
  holdSessionElsewhere,
  letSessionClaimLapse,
  sessionClaimHolder,
} from "../../testing/index.js";
import { testRedis } from "../../testing/redis.js";
import {
  SESSION_CLAIM,
  SessionClaimBusy,
  SessionClaimLost,
  sessionClaimKey,
  withSessionClaim,
} from "../session-claims.js";

const HELD = "held";

const standingClaim = (sessionId: string) =>
  Effect.gen(function* () {
    const claimed = yield* Deferred.make<void>();

    const holding = yield* Effect.forkChild(
      Effect.exit(
        withSessionClaim(
          sessionId,
          Effect.andThen(Deferred.succeed(claimed, undefined), Effect.never),
        ),
      ),
    );

    yield* Deferred.await(claimed);

    return holding;
  });

it.layer(testRedis)("a session claim", (it) => {
  it.effect("left by a holder that died is taken over once it lapses, and never before", () =>
    Effect.gen(function* () {
      const sessionId = `wrun_${randomUUID()}`;
      yield* holdSessionElsewhere(sessionId);

      const whileLive = yield* Effect.exit(
        withSessionClaim(sessionId, Effect.succeed(HELD), Duration.zero),
      );

      yield* letSessionClaimLapse(sessionId);
      const onceLapsed = yield* withSessionClaim(sessionId, Effect.succeed(HELD), Duration.zero);

      assert.deepEqual(
        { whileLive, onceLapsed, left: yield* sessionClaimHolder(sessionId) },
        { whileLive: Exit.fail(new SessionClaimBusy({ sessionId })), onceLapsed: HELD, left: null },
      );
    }),
  );

  it.effect("taken over while held ends its holder's work and leaves the new holder's claim", () =>
    Effect.gen(function* () {
      const sessionId = `wrun_${randomUUID()}`;
      const holding = yield* standingClaim(sessionId);
      yield* holdSessionElsewhere(sessionId);
      const taker = yield* sessionClaimHolder(sessionId);
      yield* TestClock.adjust(SESSION_CLAIM.RENEW);

      assert.deepEqual(yield* Fiber.join(holding), Exit.fail(new SessionClaimLost({ sessionId })));
      assert.equal(yield* sessionClaimHolder(sessionId), taker);
    }),
  );

  it.effect("is renewed to its whole hold, and no further, while its work runs", () =>
    Effect.gen(function* () {
      const { use } = yield* Redis;
      const sessionId = `wrun_${randomUUID()}`;
      const key = sessionClaimKey(sessionId);
      const holding = yield* standingClaim(sessionId);
      const hold = Duration.toMillis(SESSION_CLAIM.HOLD);
      const left = hold - Duration.toMillis(SESSION_CLAIM.RENEW);
      yield* use((client) => client.pexpire(key, left));
      yield* TestClock.adjust(SESSION_CLAIM.RENEW);

      let ttl = yield* use((client) => client.pttl(key));

      while (ttl <= left) ttl = yield* use((client) => client.pttl(key));

      assert.ok(ttl > hold - 5_000 && ttl <= hold, `${ttl} ms left`);
      yield* Fiber.interrupt(holding);
      assert.equal(yield* sessionClaimHolder(sessionId), null);
    }),
  );
});
