import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { defineMetric, METRIC_KIND, METRIC_UNIT, SyncTelemetry } from "@repo/sync";
import * as Sentry from "@sentry/core";
import { ServerRuntimeClient } from "@sentry/core/server";
import { Effect } from "effect";
import { sentryTelemetryLayer } from "./effect/index.js";

const OPENED = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "test.opened",
  attributes: { outcome: ["open", "timeout"], resumed: [true, false] },
});

const DEPTH = defineMetric({ kind: METRIC_KIND.GAUGE, name: "test.depth", attributes: {} });

const HELD = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "test.held",
  unit: METRIC_UNIT.BYTE,
  attributes: { code: [1000, 1006] },
});

it.effect("Sentry takes each metric with its unit and only its declared attributes", () =>
  Effect.gen(function* () {
    const sent: Sentry.Metric[] = [];

    const client = new ServerRuntimeClient({
      dsn: "https://key@sentry.test/1",
      integrations: [],
      stackParser: () => [],
      transport: () => ({ send: async () => ({}), flush: async () => true }),
      beforeSendMetric: (metric) => {
        sent.push(metric);

        return metric;
      },
    });

    yield* Effect.acquireRelease(
      Effect.sync(() => Sentry.getCurrentScope().setClient(client)),
      () => Effect.sync(() => Sentry.getCurrentScope().setClient(undefined)),
    );

    const telemetry = yield* SyncTelemetry;
    const opening = { outcome: "timeout", resumed: false, words: "a member's words" } as const;

    telemetry.count(OPENED, 2, opening);
    telemetry.gauge(DEPTH, 7, {});
    telemetry.distribution(HELD, 2048, { code: 1006 });

    assert.deepEqual(
      sent.map(({ type, name, value, unit, attributes }) => ({
        type,
        name,
        value,
        unit,
        attributes: Object.fromEntries(
          Object.entries(attributes ?? {}).filter(([key]) => !key.startsWith("sentry.")),
        ),
      })),
      [
        {
          type: "counter",
          name: "test.opened",
          value: 2,
          unit: undefined,
          attributes: { outcome: "timeout", resumed: false },
        },
        { type: "gauge", name: "test.depth", value: 7, unit: undefined, attributes: {} },
        {
          type: "distribution",
          name: "test.held",
          value: 2048,
          unit: "byte",
          attributes: { code: 1006 },
        },
      ],
    );
  }).pipe(Effect.provide(sentryTelemetryLayer(Sentry.metrics))),
);
