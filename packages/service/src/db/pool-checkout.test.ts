import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Fiber, Semaphore, Tracer } from "effect";
import { TestClock } from "effect/testing";
import { CHECKOUT_ATTRIBUTE, CHECKOUT_SPAN, watchedCheckouts } from "./pool-checkout.js";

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

  return { tracer, spans };
}

it.effect(
  "a checkout that waits names the procedures holding the pool, and a released one stops being counted",
  () =>
    Effect.gen(function* () {
      const { tracer, spans } = recordingTracer();
      const permits = yield* Semaphore.make(POOL_SIZE);
      const take = Effect.acquireRelease(Effect.as(permits.take(1), {}), () => permits.release(1));
      const checkout = watchedCheckouts(POOL_SIZE, "postgresql");

      const holding = (procedure: string, holdMillis: number) =>
        Effect.scoped(Effect.andThen(checkout(take), Effect.sleep(holdMillis))).pipe(
          Effect.withSpan(procedure),
          Effect.withSpan("http.server"),
          Effect.withTracer(tracer),
          Effect.forkChild,
        );

      const tasks = yield* holding("live.tasks", 1_000);
      const sidebar = yield* holding("live.sidebar", 2_000);
      yield* TestClock.adjust(100);
      const inbox = yield* holding("live.inboxItems", 0);
      yield* TestClock.adjust(2_000);
      yield* Fiber.joinAll([tasks, sidebar, inbox]);
      const later = yield* holding("live.later", 0);
      yield* Fiber.join(later);

      const checkouts = spans.filter((span) => span.name === CHECKOUT_SPAN);
      const [waiting, alone] = checkouts.slice(2).map((span) => span.attributes);

      assert.equal(waiting?.get(CHECKOUT_ATTRIBUTE.WAITED_MS), 900);
      assert.equal(waiting?.get(CHECKOUT_ATTRIBUTE.IN_USE), 2);
      assert.equal(
        waiting?.get(CHECKOUT_ATTRIBUTE.HOLDERS),
        "http.server > live.tasks 100ms, http.server > live.sidebar 100ms",
      );
      assert.equal(alone?.get(CHECKOUT_ATTRIBUTE.IN_USE), 0);
      assert.equal(alone?.get(CHECKOUT_ATTRIBUTE.HOLDERS), undefined);
    }),
);
