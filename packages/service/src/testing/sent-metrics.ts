import { type RecordingSentry, sentOfType } from "./sentry-transport.js";

export interface SentMetric {
  readonly name: string;
  readonly value: number;
  readonly unit?: string;
  readonly attributes: Readonly<Record<string, { readonly value: unknown }>>;
}

export function sentMetrics({ sent }: RecordingSentry): readonly SentMetric[] {
  return sentOfType(sent, "trace_metric").flatMap(
    ({ text }): SentMetric[] => JSON.parse(text).items,
  );
}
