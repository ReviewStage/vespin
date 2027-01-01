import {
  type Metric,
  type MetricAttributeValue,
  type MetricAttributeValues,
  type MetricKind,
  SyncTelemetry,
} from "@repo/sync";
import { Layer, Logger, References } from "effect";

export interface RecordedMetric {
  readonly name: string;
  readonly value: number;
  readonly attributes: Readonly<Record<string, MetricAttributeValue>>;
}

export function recordingTelemetry() {
  const metrics: RecordedMetric[] = [];
  const warnings: unknown[] = [];

  const recorded = (
    { name }: Metric<MetricKind, MetricAttributeValues>,
    value: number,
    attributes: Readonly<Record<string, MetricAttributeValue>>,
  ) => void metrics.push({ name, value, attributes });

  const logger = Logger.make(({ message, logLevel, fiber }) => {
    if (logLevel === "Warn")
      warnings.push([message, fiber.getRef(References.CurrentLogAnnotations)]);
  });

  return {
    metrics,
    warnings,
    named: (name: string) => metrics.filter((metric) => metric.name === name),
    layer: Layer.merge(
      Layer.succeed(SyncTelemetry, { count: recorded, gauge: recorded, distribution: recorded }),
      Logger.layer([logger]),
    ),
  };
}
