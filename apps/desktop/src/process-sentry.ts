import { signedInAccountId } from "@repo/credentials/snapshot";
import { sentryUser } from "@repo/features/sentry-account";
import type { AppState } from "@repo/host/app-state";
import type * as Sentry from "@sentry/electron/main";
import { Data, Effect, Exit, Option, Predicate, type Scope, Stream, Tracer } from "effect";

const SPAN_STATUS_ERROR = 2;

const KEPT_ATTRIBUTE_PREFIXES = ["agent.", "mirror."] as const;

const SpanStatus = Data.taggedEnum<Tracer.SpanStatus>();

function isKeptKey(key: string): boolean {
  return KEPT_ATTRIBUTE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function isKeptValue(value: unknown): value is string | number | boolean {
  return Predicate.isString(value) || Predicate.isNumber(value) || Predicate.isBoolean(value);
}

class SentrySpan implements Tracer.Span {
  readonly _tag = "Span";
  readonly name: string;
  readonly parent: Option.Option<Tracer.AnySpan>;
  readonly annotations: Tracer.Span["annotations"];
  readonly links: Tracer.SpanLink[];
  readonly kind: Tracer.SpanKind;
  readonly sampled: boolean;
  readonly attributes = new Map<string, unknown>();
  status: Tracer.SpanStatus;

  constructor(
    readonly sentry: Sentry.Span,
    options: Parameters<Tracer.Tracer["span"]>[0],
  ) {
    this.name = options.name;
    this.parent = options.parent;
    this.annotations = options.annotations;
    this.links = options.links;
    this.kind = options.kind;
    this.sampled = sentry.isRecording();
    this.status = SpanStatus.Started({ startTime: options.startTime });
  }

  get spanId(): string {
    return this.sentry.spanContext().spanId;
  }

  get traceId(): string {
    return this.sentry.spanContext().traceId;
  }

  end(endTime: bigint, exit: Exit.Exit<unknown, unknown>): void {
    if (Exit.isFailure(exit)) this.sentry.setStatus({ code: SPAN_STATUS_ERROR });
    this.sentry.end(Number(endTime / 1_000_000n));
    this.status = SpanStatus.Ended({ startTime: this.status.startTime, endTime, exit });
  }

  readonly attribute: Tracer.Span["attribute"] = (key, value) => {
    this.attributes.set(key, value);

    if (isKeptKey(key) && isKeptValue(value)) this.sentry.setAttribute(key, value);
  };

  event(): void {}

  addLinks(links: readonly Tracer.SpanLink[]): void {
    for (const link of links) this.links.push(link);
  }
}

type SpanSdk = Pick<typeof Sentry, "startInactiveSpan" | "startNewTrace">;

export function sentryTracer(sentry: SpanSdk): Tracer.Tracer {
  return Tracer.make({
    span: (options) => {
      const parent = Option.getOrUndefined(options.parent);

      const start = () =>
        sentry.startInactiveSpan({
          name: options.name,
          startTime: Number(options.startTime / 1_000_000n),
          parentSpan: parent instanceof SentrySpan ? parent.sentry : null,
        });

      return new SentrySpan(
        parent instanceof SentrySpan ? start() : sentry.startNewTrace(start),
        options,
      );
    },
  });
}

export function followAccountInReports(
  sentry: Pick<typeof Sentry, "setUser">,
  changes: Stream.Stream<Pick<AppState, "account">>,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.asVoid(
    Effect.forkScoped(
      changes.pipe(
        Stream.map((document) => signedInAccountId(document.account)),
        Stream.changes,
        Stream.runForEach((accountId) => Effect.sync(() => sentry.setUser(sentryUser(accountId)))),
      ),
    ),
  );
}
