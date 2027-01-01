import { randomUUID } from "node:crypto";
import { expect, layer } from "@effect/vitest";
import { testRedis } from "@repo/database/testing/redis";
import { Clock, Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { announcingClock, driven } from "../../testing/clock-driven.js";
import { CODER } from "./bounds.js";
import {
  agentRunnerLease,
  holdingRunner,
  holdingRunnerIfFree,
  RunnerLeaseBusy,
} from "./runner-lease.js";

layer(testRedis)("an agent's runner lease", (it) => {
  it.effect("is one holder's until its work ends, however that ends", () =>
    Effect.gen(function* () {
      const agentId = randomUUID();
      const claimed = holdingRunnerIfFree(agentId, Effect.succeed("claimed"));

      expect(yield* holdingRunner(agentId, claimed)).toEqual(Option.none());
      expect(
        yield* holdingRunner(
          agentId,
          claimed.pipe(Effect.andThen(Effect.fail("lost"))),
          Duration.zero,
        ).pipe(Effect.flip),
      ).toBe("lost");
      expect(yield* claimed).toEqual(Option.some("claimed"));
    }),
  );

  it.effect("is busy once the wait for it has passed", () =>
    Effect.gen(function* () {
      const agentId = randomUUID();
      const held = yield* agentRunnerLease(agentId, CODER.RUNNER_LEASE.HOLD);
      yield* held.acquire();

      const { clock, asleep } = yield* announcingClock;

      const fiber = yield* Effect.forkChild(
        Effect.flip(holdingRunner(agentId, Effect.void, CODER.RUNNER_LEASE.POLL)).pipe(
          Effect.provideService(Clock.Clock, clock),
        ),
      );

      expect(yield* driven({ fiber, asleep }, CODER.RUNNER_LEASE.POLL)).toBeInstanceOf(
        RunnerLeaseBusy,
      );
    }),
  );

  it.effect("passes to another once it lapses, and the first holder cannot let it go", () =>
    Effect.gen(function* () {
      const agentId = randomUUID();
      const lapsing = yield* agentRunnerLease(agentId, Duration.millis(20));
      const next = yield* agentRunnerLease(agentId, CODER.RUNNER_LEASE.HOLD);

      expect(yield* lapsing.acquire()).toBe(true);
      yield* TestClock.withLive(Effect.sleep(Duration.millis(60)));
      expect(yield* next.acquire()).toBe(true);
      expect(yield* lapsing.release).toBe(false);
      expect(yield* holdingRunnerIfFree(agentId, Effect.void)).toEqual(Option.none());
    }),
  );
});
