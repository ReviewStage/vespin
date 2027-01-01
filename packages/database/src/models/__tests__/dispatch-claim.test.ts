import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Deferred, Duration, Effect, Exit, Fiber } from "effect";
import { Redis } from "../../core/redis.js";
import { getTestDB } from "../../testing/index.js";
import { DispatchClaimHeld, waitingOutDispatchClaim } from "../dispatch-claim.js";

const refusedOnce = (landed: string[], name: string, tried: Deferred.Deferred<void>) => {
  let free = false;

  return {
    free: Effect.sync(() => {
      free = true;
    }),
    attempt: Effect.gen(function* () {
      if (!free) {
        yield* Deferred.succeed(tried, undefined);

        return yield* new DispatchClaimHeld();
      }

      landed.push(name);
    }),
  };
};

it.layer(getTestDB(), { excludeTestServices: true })(
  "a write waiting for its conversation's dispatch claim",
  (it) => {
    it.effect("lands before one that came after it, and holds up no other conversation", () =>
      Effect.gen(function* () {
        const conversationId = randomUUID();
        const landed: string[] = [];
        const tried = yield* Deferred.make<void>();
        const first = refusedOnce(landed, "first", tried);
        const land = (name: string) => Effect.sync(() => landed.push(name));

        const waiting = yield* Effect.forkChild(
          waitingOutDispatchClaim(conversationId, first.attempt),
        );

        yield* Deferred.await(tried);

        const later = yield* Effect.exit(
          waitingOutDispatchClaim(conversationId, land("later"), Duration.zero),
        );

        yield* waitingOutDispatchClaim(randomUUID(), land("elsewhere"), Duration.zero);
        yield* first.free;

        yield* Fiber.join(waiting);
        yield* waitingOutDispatchClaim(conversationId, land("later"), Duration.zero);

        assert.deepEqual(
          { later, landed },
          { later: Exit.fail(new DispatchClaimHeld()), landed: ["elsewhere", "first", "later"] },
        );
      }),
    );

    it.effect("that died is passed once its place expires", () =>
      Effect.gen(function* () {
        const { use } = yield* Redis;
        const conversationId = randomUUID();
        const key = `dispatch-waiters:${conversationId}`;
        yield* use((client) => client.hset(key, { 0: 1 }));

        const land = waitingOutDispatchClaim(
          conversationId,
          Effect.succeed("landed"),
          Duration.zero,
        );

        const whileStanding = yield* Effect.exit(land);
        yield* use((client) => client.hpexpireat(key, "0", 1));

        assert.deepEqual(
          { whileStanding, once: yield* land, left: yield* use((client) => client.exists(key)) },
          { whileStanding: Exit.fail(new DispatchClaimHeld()), once: "landed", left: 0 },
        );
      }),
    );
  },
);
