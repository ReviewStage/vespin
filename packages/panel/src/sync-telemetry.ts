import { type SentryMetrics, sentryTelemetry } from "@repo/host/sentry-telemetry";
import { NO_TELEMETRY, SyncTelemetry, type SyncTelemetrySink } from "@repo/sync";
import { Effect } from "effect";

let telemetry: SyncTelemetrySink = NO_TELEMETRY;

export function installSyncTelemetry(metrics: SentryMetrics): () => void {
  const installed = sentryTelemetry(metrics);
  telemetry = installed;

  return () => {
    if (telemetry === installed) telemetry = NO_TELEMETRY;
  };
}

export function syncTelemetry(): SyncTelemetrySink {
  return telemetry;
}

export function withSyncTelemetry<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
  return Effect.suspend(() => Effect.provideService(effect, SyncTelemetry, telemetry));
}
