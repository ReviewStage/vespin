import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import {
  defineMetric,
  METRIC_KIND,
  METRIC_UNIT,
  NO_TELEMETRY,
  SyncTelemetry,
  type SyncTelemetrySink,
} from "./index.js";

const OPENED = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "test.opened",
  attributes: { outcome: ["open", "timeout"], code: [1000, 1006], resumed: [true, false] },
});

const WAITED = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "test.waited",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: {},
});

const DEPTH = defineMetric({ kind: METRIC_KIND.GAUGE, name: "test.depth", attributes: {} });

const recorded = Effect.gen(function* () {
  const telemetry = yield* SyncTelemetry;

  telemetry.count(OPENED, 1, { outcome: "open", code: 1000, resumed: false });
  telemetry.gauge(DEPTH, 3, {});
  telemetry.distribution(WAITED, 12.5, {});

  return telemetry;
});

it.effect("an effect given no sink records to nothing", () =>
  Effect.map(recorded, (telemetry) => assert.equal(telemetry, NO_TELEMETRY)),
);

it.effect("a provided sink is handed each metric, its value, and its attributes", () =>
  Effect.gen(function* () {
    const calls: unknown[] = [];

    const sink: SyncTelemetrySink = {
      count: (...call) => void calls.push(call),
      gauge: (...call) => void calls.push(call),
      distribution: (...call) => void calls.push(call),
    };

    yield* Effect.provideService(recorded, SyncTelemetry, sink);

    assert.deepEqual(calls, [
      [OPENED, 1, { outcome: "open", code: 1000, resumed: false }],
      [DEPTH, 3, {}],
      [WAITED, 12.5, {}],
    ]);
  }),
);

it("free text and a metric of another kind do not typecheck", () => {
  const words: string = "a member's words";

  // @ts-expect-error an attribute takes only its declared values
  NO_TELEMETRY.count(OPENED, 1, { outcome: words, code: 1000, resumed: false });
  // @ts-expect-error every declared attribute is given
  NO_TELEMETRY.count(OPENED, 1, { outcome: "open" });
  // @ts-expect-error an undeclared attribute is refused
  NO_TELEMETRY.gauge(DEPTH, 1, { words });
  // @ts-expect-error a gauge is not counted
  NO_TELEMETRY.count(DEPTH, 1, {});
  // @ts-expect-error a name is a literal
  defineMetric({ kind: METRIC_KIND.GAUGE, name: words, attributes: {} });
  // @ts-expect-error an attribute's values are literals
  defineMetric({ kind: METRIC_KIND.GAUGE, name: "test.words", attributes: { said: [words] } });
});
