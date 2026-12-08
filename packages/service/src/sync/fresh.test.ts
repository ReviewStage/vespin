import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Ref } from "effect";
import { freshOnce } from "./fresh.js";

it.effect(
  "a look asked for while another runs answers from a run started after it was asked, never the one already running",
  () =>
    Effect.gen(function* () {
      const written = yield* Ref.make(0);
      const begun = yield* Deferred.make<void>();
      const released = yield* Deferred.make<void>();

      const look = freshOnce(
        Effect.gen(function* () {
          const seen = yield* Ref.get(written);
          yield* Deferred.succeed(begun, undefined);
          yield* Deferred.await(released);

          return seen;
        }),
      );

      const before = yield* Effect.forkChild(look);
      yield* Deferred.await(begun);
      yield* Ref.set(written, 1);
      const after = yield* Effect.forkChild(look);
      yield* Effect.yieldNow;
      yield* Deferred.succeed(released, undefined);

      assert.equal((yield* Fiber.join(before)).value, 0);
      assert.equal((yield* Fiber.join(after)).value, 1, "the write made before it was asked");
    }),
);
