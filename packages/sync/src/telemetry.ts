import { Context } from "effect";

export const METRIC_KIND = {
  COUNTER: "counter",
  GAUGE: "gauge",
  DISTRIBUTION: "distribution",
} as const;

export type MetricKind = (typeof METRIC_KIND)[keyof typeof METRIC_KIND];

export const METRIC_UNIT = { MILLISECOND: "millisecond", BYTE: "byte" } as const;

export type MetricUnit = (typeof METRIC_UNIT)[keyof typeof METRIC_UNIT];

export type MetricAttributeValue = string | number | boolean;

export type MetricAttributeValues = Readonly<Record<string, readonly MetricAttributeValue[]>>;

export interface Metric<Kind extends MetricKind, Values extends MetricAttributeValues> {
  readonly kind: Kind;
  readonly name: string;
  readonly unit?: MetricUnit;
  readonly attributes: Values;
}

export type MetricAttributes<Values extends MetricAttributeValues> = [keyof Values] extends [never]
  ? Readonly<Record<string, never>>
  : { readonly [Name in keyof Values]: Values[Name][number] };

type Literal<Value> = string extends Value ? never : number extends Value ? never : Value;

type LiteralValues<Values extends MetricAttributeValues> = {
  readonly [Name in keyof Values]: readonly Literal<Values[Name][number]>[];
};

export function defineMetric<
  const Kind extends MetricKind,
  const Name extends string,
  const Values extends MetricAttributeValues,
>(metric: {
  readonly kind: Kind;
  readonly name: Name & Literal<Name>;
  readonly unit?: MetricUnit;
  readonly attributes: Values & LiteralValues<Values>;
}): Metric<Kind, Values> {
  return metric;
}

type RecordMetric<Kind extends MetricKind> = <Values extends MetricAttributeValues>(
  metric: Metric<Kind, Values>,
  value: number,
  attributes: MetricAttributes<NoInfer<Values>>,
) => void;

export interface SyncTelemetrySink {
  readonly count: RecordMetric<typeof METRIC_KIND.COUNTER>;
  readonly gauge: RecordMetric<typeof METRIC_KIND.GAUGE>;
  readonly distribution: RecordMetric<typeof METRIC_KIND.DISTRIBUTION>;
}

export const NO_TELEMETRY: SyncTelemetrySink = {
  count: () => undefined,
  gauge: () => undefined,
  distribution: () => undefined,
};

export const SyncTelemetry = Context.Reference<SyncTelemetrySink>("@repo/sync/SyncTelemetry", {
  defaultValue: () => NO_TELEMETRY,
});
