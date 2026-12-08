import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Exit, Fiber } from "effect";
import { keepingSessions } from "./keeping-sessions.js";

it.effect(
  "a write waiting through a sign-out is cut off rather than run for the next account, and an earlier open settling late never lets the next session's write through",
  () =>
    Effect.gen(function* () {
      const keeping = yield* keepingSessions(true, () => true);
      const first = keeping.begun();
      const leftBehind = yield* Effect.forkChild(keeping.known);
      yield* Effect.yieldNow;

      yield* keeping.departed;
      const next = keeping.begun();
      const waiting = yield* Effect.forkChild(keeping.known);
      yield* keeping.opened(first);
      yield* Effect.yieldNow;
      const beforeItsOpen = waiting.pollUnsafe();
      yield* keeping.opened(next);

      assert.deepEqual(
        {
          leftBehind: Exit.hasInterrupts(yield* Fiber.await(leftBehind)),
          beforeItsOpen,
          afterItsOpen: Exit.isSuccess(yield* Fiber.await(waiting)),
        },
        { leftBehind: true, beforeItsOpen: undefined, afterItsOpen: true },
      );
    }),
);
