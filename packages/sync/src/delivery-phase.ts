import { Clock, Duration, Effect } from "effect";
import { defineMetric, METRIC_KIND, METRIC_UNIT, type SyncTelemetrySink } from "./telemetry.js";

const SLOW_DELIVERY_MS = 50;

export const DELIVERY_PHASE = {
  APP_STATE_STORE: "app_state_store",
  SHARE_APP_STATE: "share_app_state",
  POOL_LAND: "pool_land",
  READ_NOW: "read_now",
} as const;

export type DeliveryPhase = (typeof DELIVERY_PHASE)[keyof typeof DELIVERY_PHASE];

const SLOW_DELIVERY = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "host.delivery.slow",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { phase: Object.values(DELIVERY_PHASE) },
});

function delivered(telemetry: SyncTelemetrySink, phase: DeliveryPhase, milliseconds: number): void {
  if (milliseconds > SLOW_DELIVERY_MS)
    telemetry.distribution(SLOW_DELIVERY, milliseconds, { phase });
}

export function deliveryTimed<A>(
  telemetry: SyncTelemetrySink,
  phase: DeliveryPhase,
  step: () => A,
): A {
  const began = performance.now();

  try {
    return step();
  } finally {
    delivered(telemetry, phase, performance.now() - began);
  }
}

export const deliveryTimedEffect = <A, E, R>(
  telemetry: SyncTelemetrySink,
  phase: DeliveryPhase,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    const began = yield* Clock.monotonicTimeNanos;

    return yield* Effect.ensuring(
      effect,
      Effect.map(Clock.monotonicTimeNanos, (now) =>
        delivered(telemetry, phase, Duration.toMillis(Duration.nanos(now - began))),
      ),
    );
  });
