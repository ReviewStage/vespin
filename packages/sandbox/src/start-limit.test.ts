import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Clock, Duration, Effect } from "effect";
import { sandboxRegistry } from "./registry.js";
import { MEMORY_CALL, memorySandbox, memorySandboxEntry } from "./testing/index.js";
import { overMovingClock } from "./testing/moving-clock.js";
import { isStartLimited } from "./vocabulary.js";

const CREATE_ASK = {
  label: "agent-sandbox-fixture",
  from: { blank: true },
  tags: {},
  env: {},
} as const;

const WAKE_REACH_MILLIS = 15_000;

it.effect.each([{ retryAfterSeconds: 1 }, { retryAfterSeconds: 3 }, { retryAfterSeconds: 5 }])(
  "a start limit that keeps answering $retryAfterSeconds seconds is waited out twice, never early, then told",
  ({ retryAfterSeconds }) =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const askedAt: number[] = [];

      const memory = memorySandbox({
        refuse: (call) => {
          if (call !== MEMORY_CALL.CREATE) return undefined;
          askedAt.push(clock.currentTimeMillisUnsafe());

          return { status: 429, message: "the start limit is reached", retryAfterSeconds };
        },
      });

      const registry = yield* sandboxRegistry(
        [memorySandboxEntry(SANDBOX_PROVIDER.INSTABOX, memory, true)],
        { deploymentDefault: SANDBOX_PROVIDER.INSTABOX, unextendedCap: Duration.hours(1) },
      );

      const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.INSTABOX);
      const failure = yield* overMovingClock(Effect.flip(sandbox.create(CREATE_ASK)));
      const [first = 0, second = 0, third = 0] = askedAt;

      assert.strictEqual(isStartLimited(failure) && failure.retryAfterSeconds, retryAfterSeconds);
      assert.lengthOf(askedAt, 3);
      assert.isAtLeast(second - first, retryAfterSeconds * 1000);
      assert.isAtLeast(third - second, retryAfterSeconds * 1000);
      assert.isBelow(third - first, WAKE_REACH_MILLIS);
    }),
);
