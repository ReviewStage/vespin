import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Option } from "effect";
import { LookLane, lookLane } from "./lane.js";

const ECHO = "41";
const RECORDED_LATE = "42";
const FOREIGN = "77";
const WRITER = "writer";
const ONLOOKER = Option.some("onlooker");
const AS_WRITER = Option.some(WRITER);
const LANE_FULL = [1, 2, 3];

it.effect(
  "the writer's own echo is looked at at once while the lane is full, and every other wake waits its turn",
  () =>
    Effect.gen(function* () {
      const lane = yield* LookLane;
      const held = yield* Deferred.make<void>();
      const holding = yield* Effect.all(LANE_FULL.map(() => Deferred.make<void>()));

      const blockers = yield* Effect.forEach(holding, (begun) =>
        Effect.forkChild(
          lane.woken(
            Effect.andThen(Deferred.succeed(begun, undefined), Deferred.await(held)),
            [FOREIGN],
            ONLOOKER,
          ),
        ),
      );

      yield* Effect.forEach(holding, Deferred.await);

      const foreign = yield* Effect.forkChild(
        lane.woken(Effect.succeed("foreign"), [FOREIGN], AS_WRITER),
      );

      yield* lane.wrote(ECHO, WRITER);
      const echo = yield* lane.woken(Effect.succeed("echo"), [FOREIGN, ECHO], AS_WRITER);

      const onlooker = yield* Effect.forkChild(
        lane.woken(Effect.succeed("onlooker"), [ECHO], ONLOOKER),
      );

      const late = yield* Effect.forkChild(
        lane.woken(Effect.succeed("late"), [RECORDED_LATE], AS_WRITER),
      );

      yield* Effect.yieldNow;
      yield* lane.wrote(RECORDED_LATE, WRITER);
      const lateAnswer = yield* Fiber.join(late);

      assert.equal(echo, "echo");
      assert.equal(lateAnswer, "late");
      assert.equal(foreign.pollUnsafe(), undefined);
      assert.equal(onlooker.pollUnsafe(), undefined);

      yield* Deferred.succeed(held, undefined);
      yield* Fiber.joinAll(blockers);
      assert.equal(yield* Fiber.join(foreign), "foreign");
      assert.equal(yield* Fiber.join(onlooker), "onlooker");
    }).pipe(Effect.provide(lookLane)),
);
