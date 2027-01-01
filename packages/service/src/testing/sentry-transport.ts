import * as Sentry from "@sentry/effect";
import { Effect, Layer, Predicate, Schema } from "effect";
import { type SentryOptions, sentryLayer, sentryOptions } from "../observability/sentry.js";

const FIXTURE_SENTRY_DSN = "https://public@sentry.invalid/1";

type Transport = NonNullable<NonNullable<SentryOptions>["transport"]>;

const ItemHeaderSchema = Schema.Struct({ type: Schema.String });

const decodeItemHeader = Schema.decodeUnknownSync(Schema.fromJsonString(ItemHeaderSchema));

function processHandlers(): ReadonlySet<unknown> {
  return new Set([
    ...process.listeners("uncaughtException"),
    ...process.listeners("unhandledRejection"),
  ]);
}

export interface SentItem {
  readonly type: string;
  readonly text: string;
}

export interface RecordingSentry {
  readonly sent: SentItem[];
  readonly layer: Layer.Layer<never>;
}

function itemsOf(body: string): SentItem[] {
  const [, ...lines] = body.split("\n").filter((line) => line.length > 0);
  const items: SentItem[] = [];

  for (let at = 0; at + 1 < lines.length; at += 2) {
    items.push({
      type: decodeItemHeader(lines[at] ?? "{}").type,
      text: lines[at + 1] ?? "{}",
    });
  }

  return items;
}

function recordingTransport(sent: SentItem[]): Transport {
  return (options) =>
    Sentry.createTransport(options, (request) => {
      const body = Predicate.isString(request.body)
        ? request.body
        : new TextDecoder().decode(request.body);

      sent.push(...itemsOf(body));

      return Promise.resolve({});
    });
}

function fixtureOptions(transport: Transport, sampleRate: number): SentryOptions {
  return {
    ...sentryOptions(),
    dsn: FIXTURE_SENTRY_DSN,
    environment: "test",
    tracesSampler: () => sampleRate,
    transport,
  };
}

function recording(sent: SentItem[], started: Layer.Layer<never>): RecordingSentry {
  let standing = processHandlers();

  const added = <Handler>(handlers: readonly Handler[]): Handler[] =>
    handlers.filter((handler) => !standing.has(handler));

  const closed = Layer.effectDiscard(
    Effect.sync(() => {
      standing = processHandlers();
    }).pipe(
      Effect.andThen(Effect.addFinalizer(() => Effect.promise(() => Sentry.close()))),
      Effect.andThen(
        Effect.addFinalizer(() =>
          Effect.sync(() => {
            for (const handler of added(process.listeners("uncaughtException"))) {
              process.removeListener("uncaughtException", handler);
            }

            for (const handler of added(process.listeners("unhandledRejection"))) {
              process.removeListener("unhandledRejection", handler);
            }
          }),
        ),
      ),
    ),
  );

  return { sent, layer: Layer.provideMerge(started, closed) };
}

export function recordingSentry(sampleRate = 1): RecordingSentry {
  const sent: SentItem[] = [];

  return recording(sent, sentryLayer(fixtureOptions(recordingTransport(sent), sampleRate)));
}

export function sentOfType(sent: readonly SentItem[], type: string): SentItem[] {
  return sent.filter((item) => item.type === type);
}
