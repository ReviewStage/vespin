import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Fiber, Option, Predicate, Semaphore, Tracer } from "effect";
import { TestClock } from "effect/testing";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import { watchedCheckouts } from "./pool-checkout.js";

const POOL_SIZE = 2;

function recordingTracer() {
  const spans: Tracer.NativeSpan[] = [];

  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options);
      spans.push(span);

      return span;
    },
  });

  const checkoutUnder = (procedure: string) =>
    spans.find(
      (span) =>
        span.name === "db.pool.checkout" &&
        Option.exists(
          span.parent,
          (parent) => Predicate.isTagged(parent, "Span") && parent.name === procedure,
        ),
    )?.attributes;

  return { tracer, checkoutUnder };
}

it.effect(
  "a checkout that waits, even one given up on, names the procedures holding the pool, and a released one stops being counted",
  () =>
    Effect.gen(function* () {
      const { tracer, checkoutUnder } = recordingTracer();
      const permits = yield* Semaphore.make(POOL_SIZE);

      const take = Effect.acquireRelease(Effect.interruptible(Effect.as(permits.take(1), {})), () =>
        permits.release(1),
      );

      const checkout = watchedCheckouts(POOL_SIZE, "postgres");

      const traced = <A>(procedure: string, effect: Effect.Effect<A>) =>
        effect.pipe(
          Effect.withSpan(procedure),
          Effect.withSpan("http.server"),
          Effect.withTracer(tracer),
          Effect.forkChild,
        );

      const holding = (procedure: string, holdMillis: number) =>
        traced(procedure, Effect.scoped(Effect.andThen(checkout(take), Effect.sleep(holdMillis))));

      const tasks = yield* holding("live.tasks", 1_000);
      const sidebar = yield* holding("live.sidebar", 2_000);
      yield* TestClock.adjust(100);
      const inbox = yield* holding("live.inboxItems", 0);

      const abandoned = yield* traced(
        "live.abandoned",
        Effect.timeoutOption(Effect.scoped(checkout(take)), 300),
      );

      yield* TestClock.adjust(2_000);
      yield* Fiber.joinAll([tasks, sidebar, inbox, abandoned]);
      const later = yield* holding("live.later", 0);
      yield* Fiber.join(later);

      const holders = "http.server > live.tasks 100ms, http.server > live.sidebar 100ms";
      const waiting = checkoutUnder("live.inboxItems");
      const givenUp = checkoutUnder("live.abandoned");
      const alone = checkoutUnder("live.later");

      assert.equal(waiting?.get("db.pool.waited_ms"), 900);
      assert.equal(waiting?.get("db.pool.in_use"), 2);
      assert.equal(waiting?.get("db.pool.holders"), holders);
      assert.equal(givenUp?.get("db.pool.waited_ms"), 300);
      assert.equal(givenUp?.get("db.pool.holders"), holders);
      assert.equal(alone?.get("db.pool.in_use"), 0);
      assert.equal(alone?.get("db.pool.holders"), undefined);
    }),
);

it.effect("every checkout reports its wait, and one that waits long names who holds the pool", () =>
  Effect.gen(function* () {
    const seen = yield* sentTelemetry(
      Effect.gen(function* () {
        const permits = yield* Semaphore.make(1);
        const checkout = watchedCheckouts(1, "postgres");

        const take = Effect.acquireRelease(
          Effect.interruptible(Effect.as(permits.take(1), {})),
          () => permits.release(1),
        );

        const held = (procedure: string, millis: number) =>
          Effect.scoped(Effect.andThen(checkout(take), Effect.sleep(millis))).pipe(
            Effect.withSpan(procedure),
            Effect.annotateLogs({ procedure }),
            Effect.forkChild,
          );

        const first = yield* held("live.tasks", 199);
        yield* Effect.yieldNow;
        const second = yield* held("live.sidebar", 201);
        yield* Effect.yieldNow;
        yield* TestClock.adjust(199);
        const third = yield* held("live.inboxItems", 0);
        yield* Effect.yieldNow;
        yield* TestClock.adjust(201);
        yield* Fiber.joinAll([first, second, third]);
      }),
    );

    assert.deepEqual(
      seen.metrics("app.db.pool.wait_ms"),
      [0, 199, 201].map((value) => ({ value, unit: "millisecond", attributes: {} })),
    );
    assert.deepEqual(seen.warnings, [
      {
        message: "a database checkout waited long for a connection",
        waitMs: 201,
        inUse: 1,
        holders: "live.sidebar 0ms",
        procedure: "live.inboxItems",
      },
    ]);
  }),
);
