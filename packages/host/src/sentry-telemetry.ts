import { reportsOnceStarted } from "@repo/features/sentry-early-reports";
import {
  type Metric,
  type MetricAttributeValue,
  type MetricAttributeValues,
  type MetricKind,
  type MetricUnit,
  SyncTelemetry,
  type SyncTelemetrySink,
} from "@repo/sync";
import { Layer, Struct } from "effect";

interface SentryMetricOptions {
  readonly unit?: MetricUnit;
  readonly attributes: Readonly<Record<string, MetricAttributeValue>>;
}

export type SendMetric = (name: string, value: number, options: SentryMetricOptions) => void;

export interface SentryMetrics {
  readonly count: SendMetric;
  readonly gauge: SendMetric;
  readonly distribution: SendMetric;
}

function sendingDeclared(send: SendMetric) {
  return (
    { name, unit, attributes: declared }: Metric<MetricKind, MetricAttributeValues>,
    value: number,
    given: Readonly<Record<string, MetricAttributeValue>>,
  ): void => {
    const attributes = Struct.pick(given, Object.keys(declared));

    send(name, value, unit === undefined ? { attributes } : { unit, attributes });
  };
}

export function sentryTelemetry(metrics: SentryMetrics): SyncTelemetrySink {
  return {
    count: sendingDeclared(metrics.count),
    gauge: sendingDeclared(metrics.gauge),
    distribution: sendingDeclared(metrics.distribution),
  };
}

export function sentryTelemetryLayer(metrics: SentryMetrics): Layer.Layer<never> {
  return Layer.succeed(SyncTelemetry, sentryTelemetry(metrics));
}

export function sentryMetricsOver(
  sent: (send: keyof SentryMetrics, ...metric: Parameters<SendMetric>) => void,
): SentryMetrics {
  return {
    count: (...metric) => sent("count", ...metric),
    gauge: (...metric) => sent("gauge", ...metric),
    distribution: (...metric) => sent("distribution", ...metric),
  };
}

const EARLY_METRICS_KEPT = 200;

export function sentryMetricsOnceStarted(
  started: Promise<SentryMetrics | undefined>,
): SentryMetrics {
  const { say } = reportsOnceStarted(started, EARLY_METRICS_KEPT);

  return sentryMetricsOver((send, ...metric) => {
    say((metrics) => metrics[send](...metric));
  });
}
