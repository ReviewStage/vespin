import type { MetricAttributeValue, SyncTelemetrySink } from "../telemetry.js";

export interface RecordedMetric {
  readonly name: string;
  readonly value: number;
  readonly attributes: Readonly<Record<string, MetricAttributeValue>>;
}

export function recordingTelemetry() {
  const recorded: RecordedMetric[] = [];

  const record = (
    metric: { readonly name: string },
    value: number,
    attributes: Readonly<Record<string, MetricAttributeValue>>,
  ): void => {
    recorded.push({ name: metric.name, value, attributes });
  };

  const sink: SyncTelemetrySink = { count: record, gauge: record, distribution: record };

  return { sink, of: (name: string) => recorded.filter((each) => each.name === name) };
}
