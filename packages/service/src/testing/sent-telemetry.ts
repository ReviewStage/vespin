import { Array as Arr, Effect, Logger, References } from "effect";
import { recordingSentry, sentOfType } from "./sentry-transport.js";

interface SentMetric {
  readonly name: string;
  readonly value: number;
  readonly unit?: string;
  readonly attributes: Readonly<Record<string, { readonly value: unknown }>>;
}

const SDK_ATTRIBUTE = /^(?:sentry\.|server\.address$)/;

export const ownAttributes = (attributes: SentMetric["attributes"]) =>
  Object.fromEntries(
    Object.entries(attributes).flatMap(([name, { value }]) =>
      SDK_ATTRIBUTE.test(name) ? [] : [[name, value]],
    ),
  );

export const sentTelemetry = Effect.fnUntraced(function* <E, R>(run: Effect.Effect<void, E, R>) {
  const sentry = recordingSentry();
  const warnings: unknown[] = [];

  const logger = Logger.make(({ fiber, logLevel, message }) => {
    if (logLevel !== "Warn") return;
    const [words] = Arr.isArray(message) ? message : [message];
    warnings.push({ message: words, ...fiber.getRef(References.CurrentLogAnnotations) });
  });

  yield* run.pipe(Effect.provide(Logger.layer([logger])), Effect.provide(sentry.layer));

  const metrics = sentOfType(sentry.sent, "trace_metric");
  const events = sentOfType(sentry.sent, "event");

  const sent = metrics.flatMap(({ text }): SentMetric[] => JSON.parse(text).items);

  return {
    warnings,
    events: events.map(({ text }) => JSON.parse(text)),
    metrics: (name: string) =>
      sent
        .filter((metric) => metric.name === name)
        .map(({ value, unit, attributes }) => ({
          value,
          ...(unit === undefined ? undefined : { unit }),
          attributes: ownAttributes(attributes),
        })),
    text: JSON.stringify([warnings, metrics, events]),
  };
});
