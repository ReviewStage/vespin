import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Duration, Effect, Fiber, Option, Tracer } from "effect";
import { TestClock } from "effect/testing";
import { heldOrStanding } from "./held-read.js";

const HOLD_SPAN = "hold";
const LOOK_SPAN = "look";
const POLL = Duration.millis(100);
const HOLD = Duration.millis(350);

const heldUnder = (sampled: boolean, movedAt: number, skipped: readonly number[] = []) =>
  Effect.gen(function* () {
    const spans: Tracer.NativeSpan[] = [];

    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);

        return span;
      },
    });

    let looks = 0;
    let gates = 0;

    const look = Effect.sync(() => {
      looks += 1;

      return looks;
    }).pipe(Effect.withSpan(LOOK_SPAN));

    const gated = Effect.succeed(
      Option.some({
        unmoved: () =>
          Effect.sync(() => {
            gates += 1;

            return skipped.includes(gates);
          }),
      }),
    );

    const holding = yield* heldOrStanding(
      look,
      (standing) => standing >= movedAt,
      [],
      POLL,
      HOLD,
      gated,
    ).pipe(Effect.withSpan(HOLD_SPAN, { sampled }), Effect.withTracer(tracer), Effect.forkChild);

    yield* TestClock.adjust(HOLD);
    yield* Fiber.join(holding);

    return {
      looks,
      traced: spans.filter(({ name }) => name === LOOK_SPAN).length,
      attributes: Object.fromEntries(
        spans.find(({ name }) => name === HOLD_SPAN)?.attributes ?? [],
      ),
    };
  });

it.effect("a sampled hold traces its woken looks and says how it ended", () =>
  Effect.gen(function* () {
    assert.deepEqual(yield* heldUnder(true, 2, [1]), {
      looks: 2,
      traced: 2,
      attributes: {
        "held_read.hold_ms": 200,
        "held_read.wakeups": 2,
        "held_read.unmoved_skips": 1,
        "held_read.outcome": "moved",
      },
    });

    assert.deepEqual(yield* heldUnder(true, 1), {
      looks: 1,
      traced: 1,
      attributes: {
        "held_read.hold_ms": 0,
        "held_read.wakeups": 0,
        "held_read.unmoved_skips": 0,
        "held_read.outcome": "immediate",
      },
    });

    assert.deepEqual(yield* heldUnder(true, Number.POSITIVE_INFINITY), {
      looks: 4,
      traced: 4,
      attributes: {
        "held_read.hold_ms": 350,
        "held_read.wakeups": 3,
        "held_read.unmoved_skips": 0,
        "held_read.outcome": "timeout",
      },
    });
  }),
);

it.effect("an unsampled hold's woken looks open no spans", () =>
  Effect.gen(function* () {
    const { looks, traced } = yield* heldUnder(false, 3);

    assert.equal(looks, 3);
    assert.equal(traced, 1);
  }),
);
