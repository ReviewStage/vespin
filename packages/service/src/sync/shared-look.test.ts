import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Ref } from "effect";
import { sharedLook } from "./shared-look.js";

const keyOf = (viewer: string) => ({
  read: "tasks",
  viewer,
  params: { workspaceId: "w-1", userId: viewer },
  asked: { cursor: "c-1" },
});

it.effect(
  "two holders of one read, viewer and params asking while a look runs share the next look's answer, and another viewer never does",
  () =>
    Effect.gen(function* () {
      const runs = yield* Ref.make(0);
      const begun = yield* Deferred.make<void>();
      const released = yield* Deferred.make<void>();

      const look = Effect.gen(function* () {
        const run = yield* Ref.updateAndGet(runs, (count) => count + 1);

        if (run === 1) {
          yield* Deferred.succeed(begun, undefined);
          yield* Deferred.await(released);
        }

        return run;
      });

      const first = yield* Effect.forkChild(sharedLook(keyOf("dana"), look));
      yield* Deferred.await(begun);
      const second = yield* Effect.forkChild(sharedLook(keyOf("dana"), look));
      const third = yield* Effect.forkChild(sharedLook(keyOf("dana"), look));
      const other = yield* Effect.forkChild(sharedLook(keyOf("eli"), look));
      yield* Effect.yieldNow;
      yield* Deferred.succeed(released, undefined);

      const [, secondRun, thirdRun, otherRun] = yield* Fiber.joinAll([first, second, third, other]);

      assert.equal(secondRun, thirdRun, "one answer for the same viewer's two holders");
      assert.notEqual(otherRun, secondRun, "another viewer's own answer");
    }),
);
