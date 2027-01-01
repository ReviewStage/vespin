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
  readonly unit?: string;
  readonly attributes: Readonly<Record<string, { readonly value: unknown }>>;
}

const observed = Effect.fnUntraced(function* (run: Effect.Effect<void>) {
  const sentry = recordingSentry();
  const warnings: unknown[] = [];

  const logger = Logger.make(({ fiber, logLevel }) => {
    if (logLevel === "Warn") warnings.push(fiber.getRef(References.CurrentLogAnnotations));
  });

  yield* run.pipe(
    Effect.provide(lookLane),
    Effect.provide(Logger.layer([logger])),
    Effect.provide(sentry.layer),
  );

  const metrics = sentOfType(sentry.sent, "trace_metric").flatMap(
    ({ text }): SentMetric[] => JSON.parse(text).items,
  );

  const named = (name: string) =>
    metrics.filter((metric) => metric.name === `app.look_lane.${name}`);

  return {
    warnings,
    modes: named("admissions").map(({ attributes }) => attributes.mode?.value),
    values: (name: string) => named(name).map(({ value }) => value),
    units: (name: string) => new Set(named(name).map(({ unit }) => unit)),
  };
});

const filled = Effect.fnUntraced(function* (look: Effect.Effect<void>) {
  const lane = yield* LookLane;

  const blockers = yield* Effect.forEach(LANE_FULL, () =>
    Effect.forkChild(lane.woken(look, [FOREIGN], ONLOOKER)),
  );

  yield* Effect.yieldNow;

  return { lane, blockers };
});

it.effect("each admission reports its mode, its wait, its hold, and the lane's standing", () =>
  Effect.gen(function* () {
    const seen = yield* observed(
      Effect.gen(function* () {
        const held = yield* Deferred.make<void>();
        const { lane, blockers } = yield* filled(Deferred.await(held));
        const queued = yield* Effect.forkChild(lane.woken(Effect.void, [FOREIGN], AS_WRITER));
        const late = yield* Effect.forkChild(lane.woken(Effect.void, [RECORDED_LATE], AS_WRITER));

        yield* Effect.yieldNow;
        yield* lane.wrote(ECHO, WRITER);
        yield* lane.woken(Effect.void, [ECHO], AS_WRITER);
        yield* TestClock.adjust("250 millis");
        yield* lane.wrote(RECORDED_LATE, WRITER);
        yield* Fiber.join(late);
        yield* TestClock.adjust("1 millis");
        yield* Deferred.succeed(held, undefined);
        yield* Fiber.joinAll([...blockers, queued]);
      }),
    );

    assert.deepEqual(seen.modes, [
      "immediate",
      "immediate",
      "immediate",
      "own_bypass",
      "own_bypass",
      "queued",
    ]);
    assert.deepEqual(seen.values("wait_ms"), [0, 0, 0, 0, 250, 251]);
    assert.deepEqual(
      seen.values("hold_ms").toSorted((a, b) => a - b),
      [0, 251, 251, 251],
    );
    assert.deepEqual(seen.units("wait_ms"), new Set(["millisecond"]));
    assert.deepEqual(seen.units("hold_ms"), new Set(["millisecond"]));
    assert.deepEqual(seen.values("waiters"), [1, 2, 1, 0]);
    assert.deepEqual(seen.values("in_use").slice(0, 3), [1, 2, 3]);
    assert.equal(Math.max(...seen.values("in_use")), 3);
    assert.equal(seen.values("in_use").at(-1), 0);
    assert.deepEqual(seen.warnings, [{ waitMs: 251, mode: "queued", inUse: 3, waiters: 0 }]);
  }),
);

it.effect("a look that fails or is interrupted, holding or waiting, leaves the lane's counts", () =>
  Effect.gen(function* () {
    const seen = yield* observed(
      Effect.gen(function* () {
        const { lane, blockers } = yield* filled(Effect.never);
        const waiting = yield* Effect.forkChild(lane.woken(Effect.void, [FOREIGN], AS_WRITER));

        yield* Effect.yieldNow;
        yield* Fiber.interrupt(waiting);
        yield* TestClock.adjust("10 millis");
        yield* Fiber.interruptAll(blockers);
        yield* Effect.exit(lane.woken(Effect.die("broken"), [FOREIGN], ONLOOKER));
        yield* Effect.flip(lane.woken(Effect.fail("refused"), [FOREIGN], ONLOOKER));
      }),
    );

    assert.deepEqual(
      seen.modes,
      Array.from({ length: 5 }, () => "immediate"),
    );
    assert.deepEqual(seen.values("waiters"), [1, 0]);
    assert.deepEqual(seen.values("in_use"), [1, 2, 3, 2, 1, 0, 1, 0, 1, 0]);
    assert.deepEqual(seen.values("hold_ms"), [10, 10, 10, 0, 0]);
    assert.deepEqual(seen.warnings, []);
  }),
);
