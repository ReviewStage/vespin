import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Logger, Option, References } from "effect";
import { TestClock } from "effect/testing";
import { recordingSentry, sentOfType } from "../testing/sentry-transport.js";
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

interface SentMetric {
  readonly name: string;
  readonly value: number;
  readonly attributes: Readonly<Record<string, { readonly value: unknown }>>;
}

it.effect(
  "the lane reports each admission, its wait and hold, its standing, and warns of a long wait",
  () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();
      const warned: unknown[] = [];

      const logger = Logger.make(({ fiber, logLevel }) => {
        if (logLevel === "Warn") warned.push(fiber.getRef(References.CurrentLogAnnotations));
      });

      yield* Effect.gen(function* () {
        const lane = yield* LookLane;
        const held = yield* Deferred.make<void>();

        const blockers = yield* Effect.forEach(LANE_FULL, () =>
          Effect.forkChild(lane.woken(Deferred.await(held), [FOREIGN], ONLOOKER)),
        );

        yield* Effect.yieldNow;

        const waiting = yield* Effect.forkChild(lane.woken(Effect.void, [FOREIGN], AS_WRITER));
        const leaving = yield* Effect.forkChild(lane.woken(Effect.void, [FOREIGN], AS_WRITER));

        yield* Effect.yieldNow;
        yield* lane.wrote(ECHO, WRITER);
        yield* lane.woken(Effect.void, [ECHO], AS_WRITER);
        yield* Fiber.interrupt(leaving);
        yield* TestClock.adjust("300 millis");
        yield* Deferred.succeed(held, undefined);
        yield* Fiber.joinAll([...blockers, waiting]);
      }).pipe(
        Effect.provide(lookLane),
        Effect.provide(Logger.layer([logger])),
        Effect.provide(sentry.layer),
      );

      const metrics = sentOfType(sentry.sent, "trace_metric").flatMap(
        ({ text }): SentMetric[] => JSON.parse(text).items,
      );

      const valuesOf = (name: string) =>
        metrics.filter((metric) => metric.name === name).map(({ value }) => value);

      const modes = metrics
        .filter(({ name }) => name === "app.look_lane.admissions")
        .map(({ attributes }) => attributes.mode?.value);

      assert.deepEqual(modes, ["immediate", "immediate", "immediate", "own_bypass", "queued"]);
      assert.deepEqual(valuesOf("app.look_lane.wait_ms"), [0, 0, 0, 0, 300]);
      assert.deepEqual(valuesOf("app.look_lane.hold_ms").sort(), [0, 300, 300, 300]);
      assert.deepEqual(valuesOf("app.look_lane.waiters"), [1, 2, 1, 0]);
      assert.equal(Math.max(...valuesOf("app.look_lane.in_use")), 3);
      assert.equal(valuesOf("app.look_lane.in_use").at(-1), 0);
      assert.equal(warned.length, 1);
      assert.deepEqual(warned[0], { waitMs: 300, mode: "queued", inUse: 3, waiters: 0 });
    }),
);
