import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Duration, Effect, Fiber, Option, Tracer } from "effect";
import { TestClock } from "effect/testing";
import { heldOrStanding } from "./held-read.js";

const POLL = Duration.seconds(1);
const HOLD = Duration.millis(3_500);
const LOOK = "look";

interface Hold {
  readonly movesAtLook: number;
  readonly sampled?: boolean;
  readonly unmovedWakes?: number;
  readonly heldBackWakes?: number;
}

const heldTrace = Effect.fnUntraced(function* (hold: Hold) {
  const { movesAtLook, sampled = true, unmovedWakes = 0, heldBackWakes = 0 } = hold;
  const spans: Tracer.NativeSpan[] = [];

  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options);
      spans.push(span);

      return span;
    },
  });

  let looks = 0;
  let gated = 0;
  let mayMoveAsks = 0;

  const waiting = yield* heldOrStanding(
    Effect.sync(() => ++looks).pipe(Effect.withSpan(LOOK)),
    (look) => look >= movesAtLook,
    [],
    POLL,
    HOLD,
    Effect.succeedSome({ unmoved: () => Effect.sync(() => ++gated <= unmovedWakes) }),
    {
      holds: () => heldBackWakes > 0,
      mayMove: () => Effect.sync(() => ++mayMoveAsks > heldBackWakes),
    },
  ).pipe(
    Effect.withSpan("procedure", { sampled }),
    Effect.withTracer(tracer),
    Effect.forkChild({ startImmediately: true }),
  );

  yield* TestClock.adjust(HOLD);
  yield* Fiber.join(waiting);

  const procedure = spans.find(({ name }) => name === "procedure");
  assert.ok(procedure !== undefined);

  const lookSpans = spans.filter(
    ({ name, parent }) =>
      name === LOOK && Option.exists(parent, ({ spanId }) => spanId === procedure.spanId),
  );

  return { attributes: Object.fromEntries(procedure.attributes), looks, traced: lookSpans.length };
});

it.effect("a held read's woken looks are traced under a sampled span alone", () =>
  Effect.gen(function* () {
    const sampled = yield* heldTrace({ movesAtLook: 3 });
    const unsampled = yield* heldTrace({ movesAtLook: 3, sampled: false });

    assert.deepEqual([sampled.looks, sampled.traced], [3, 3]);
    assert.deepEqual([unsampled.looks, unsampled.traced], [3, 1]);
  }),
);

const HOLDS: readonly {
  readonly when: string;
  readonly hold: Hold;
  readonly attributes: Readonly<Record<string, number | string>>;
}[] = [
  {
    when: "its first look moved",
    hold: { movesAtLook: 1 },
    attributes: {
      "held_read.hold_ms": 0,
      "held_read.wakeups": 0,
      "held_read.unmoved_skips": 0,
      "held_read.outcome": "immediate",
    },
  },
  {
    when: "a woken look moved after a wake the gate called unmoved and one still held back",
    hold: { movesAtLook: 2, unmovedWakes: 1, heldBackWakes: 1 },
    attributes: {
      "held_read.hold_ms": 3_000,
      "held_read.wakeups": 3,
      "held_read.unmoved_skips": 2,
      "held_read.outcome": "moved",
    },
  },
  {
    when: "nothing moved before it ran out",
    hold: { movesAtLook: Number.POSITIVE_INFINITY, unmovedWakes: 1 },
    attributes: {
      "held_read.hold_ms": 3_500,
      "held_read.wakeups": 3,
      "held_read.unmoved_skips": 1,
      "held_read.outcome": "timeout",
    },
  },
];

for (const { when, hold, attributes } of HOLDS) {
  it.effect(`a held read's span tells how it was held when ${when}`, () =>
    Effect.gen(function* () {
      assert.deepEqual((yield* heldTrace(hold)).attributes, attributes);
    }),
  );
}
