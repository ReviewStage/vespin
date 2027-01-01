import {
  type Metric,
  type MetricAttributeValue,
  type MetricAttributeValues,
  type MetricKind,
  type MetricUnit,
  SyncTelemetry,
} from "@repo/sync";
import { Layer, Struct } from "effect";

interface SentryMetricOptions {
  readonly unit?: MetricUnit;
  readonly attributes: Readonly<Record<string, MetricAttributeValue>>;
}

type SendMetric = (name: string, value: number, options: SentryMetricOptions) => void;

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

export function sentryTelemetryLayer(metrics: SentryMetrics): Layer.Layer<never> {
  return Layer.succeed(SyncTelemetry, {
    count: sendingDeclared(metrics.count),
    gauge: sendingDeclared(metrics.gauge),
    distribution: sendingDeclared(metrics.distribution),
  });
}
