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

const SDK_ATTRIBUTE = /^(?:sentry\.|server\.address$)/;

export const ownAttributes = (attributes: SentMetric["attributes"]) =>
  Object.fromEntries(
    Object.entries(attributes).flatMap(([key, attribute]) =>
      SDK_ATTRIBUTE.test(key) ? [] : [[key, attribute.value]],
    ),
  );

export function countedWebhooks(sentry: RecordingSentry) {
  return sentWebhookMetrics(sentry).flatMap(({ name, attributes }) =>
    name === "app.webhook.received" ? [[attributes.provider, attributes.outcome]] : [],
  );
}

export function timedWebhooks(sentry: RecordingSentry) {
  return sentWebhookMetrics(sentry).flatMap(({ name, attributes }) =>
    name === "app.webhook.duration_ms" ? [attributes.provider] : [],
  );
}

export function sentWebhookMetrics(sentry: RecordingSentry) {
  return sentMetrics(sentry)
    .filter(({ name }) => name.startsWith("app.webhook."))
    .map(({ name, value, unit, attributes }) => ({
      name,
      value,
      ...(unit === undefined ? undefined : { unit }),
      attributes: ownAttributes(attributes),
    }));
}
