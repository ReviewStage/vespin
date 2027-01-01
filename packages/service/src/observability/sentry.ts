import type { RunnerTrace } from "@repo/agent-runner/protocol";
import {
  scrubbedAttributes,
  scrubbedQueryParams,
  scrubbedUrl,
  withoutPresignedGrants,
} from "@repo/features/sentry-addresses";
import * as Sentry from "@sentry/effect";
import {
  addBreadcrumb,
  type ErrorEvent,
  type EventHint,
  SentryEffectExternalSpanLayer,
} from "@sentry/effect/server";
import { nodeProfilingIntegration } from "@sentry/profiling-node";
import {
  Array as Arr,
  Clock,
  Duration,
  Effect,
  ErrorReporter,
  Exit,
  Layer,
  Logger,
  Option,
  Predicate,
  References,
  Tracer,
} from "effect";
import { HttpMiddleware, HttpRouter, HttpServerRequest } from "effect/http";
import { queueDeliverySpan } from "../queues/queue-delivery.js";

export const SENTRY_ENVIRONMENT = {
  DSN: "SENTRY_DSN",
  DEPLOYMENT: "VERCEL_ENV",
  RELEASE: "VERCEL_GIT_COMMIT_SHA",
  REGION: "VERCEL_REGION",
} as const;

const UNNAMED_DEPLOYMENT = "development";

const INSTANCE_ATTRIBUTE = { REGION: "vercel.region", COLD_START: "faas.coldstart" } as const;

let coldStart: boolean | undefined;

function instanceAttributes() {
  const region = process.env[SENTRY_ENVIRONMENT.REGION];

  return {
    ...(region ? { [INSTANCE_ATTRIBUTE.REGION]: region } : undefined),
    ...(coldStart === undefined ? undefined : { [INSTANCE_ATTRIBUTE.COLD_START]: coldStart }),
  };
}

const SEVERITY_LEVEL = { Fatal: "fatal", Warn: "warning" } as const;

const PROMISE_EDGE_MECHANISM = { type: "vespin.promise_edge", handled: false } as const;

export interface CronMonitor {
  readonly slug: string;
  readonly crontab: string;
  readonly maxRuntimeMinutes: number;
  readonly checkInMarginMinutes: number;
  readonly failuresBeforeIssue: number;
}

type MonitorConfig = NonNullable<Parameters<typeof Sentry.captureCheckIn>[1]>;

const TRACES_SAMPLE_RATE = 0.01;

const LOW_VOLUME_TRACES_SAMPLE_RATE = 0.001;

const LIVE_SPAN_PREFIX = "live.";

const GITHUB_WEBHOOK_PATH = "/api/github/webhook";

const SEND_ROOT_SPAN = {
  AGENTS_START: "agents.start",
  AGENTS_START_FROM: "agents.startFrom",
  TASKS_CREATE: "tasks.create",
  MESSAGES_SEND: "messages.send",
  MESSAGES_QUEUE: "messages.queue",
  START_AGENT: "web/startAgent",
  STEER_AGENT: "web/steerAgent",
  SLACK_INBOUND_DELIVERY: queueDeliverySpan("slack-inbound"),
} as const;

const SEND_ROOT_SPAN_NAMES: ReadonlySet<string> = new Set(Object.values(SEND_ROOT_SPAN));

const LOW_VOLUME_ROOT_SPAN = {
  GITHUB_WEBHOOK_HTTP: "POST /api/github/webhook",
  GITHUB_WEBHOOK_ENDPOINT: "web/githubWebhookEndpoint",
  GITHUB_DELIVERY_READS: "web/githubDeliveryReads",
  CONSUME_DUE_CHECK: "web/consumeDueCheckMessage",
  GITHUB_READS_DELIVERY: queueDeliverySpan("github-delivery-reads"),
  DUE_CHECK_DELIVERY: queueDeliverySpan("due-checks"),
} as const;

const LOW_VOLUME_ROOT_SPAN_NAMES: ReadonlySet<string> = new Set(
  Object.values(LOW_VOLUME_ROOT_SPAN),
);

function isLowVolumeSpan(name: string): boolean {
  return name.startsWith(LIVE_SPAN_PREFIX) || LOW_VOLUME_ROOT_SPAN_NAMES.has(name);
}

function httpServerSpanName(request: HttpServerRequest.HttpServerRequest): string {
  const pathname = Option.getOrUndefined(
    Option.map(HttpServerRequest.toURL(request), (url) => url.pathname),
  );

  return pathname === GITHUB_WEBHOOK_PATH ? `${request.method} ${pathname}` : request.method;
}

const spanNamedForRoute = Effect.gen(function* () {
  const { method } = yield* HttpServerRequest.HttpServerRequest;
  const { route } = yield* HttpRouter.RouteContext;

  yield* Effect.sync(() => Sentry.getActiveSpan()?.updateName(`${method} ${route.path}`));
});

export const routeNamedSpans = HttpRouter.middleware((handled) =>
  Effect.andThen(spanNamedForRoute, handled),
).layer;

export interface AgentTraceIds {
  readonly agentId: string;
  readonly userId: string;
  readonly workspaceId: string;
  readonly repository: string | null;
  readonly harness: string | undefined;
}

export function agentSpanAttributes(ids: AgentTraceIds) {
  return {
    "agent.id": ids.agentId,
    "user.id": ids.userId,
    "workspace.id": ids.workspaceId,
    ...(ids.repository === null ? undefined : { repository: ids.repository }),
    ...(ids.harness === undefined ? undefined : { harness: ids.harness }),
  } satisfies Record<string, string>;
}

export const agentSpansAnnotated = (ids: AgentTraceIds): Effect.Effect<void> =>
  Effect.currentSpan.pipe(
    Effect.flatMap((current) =>
      Effect.sync(() => {
        const attributes = Object.entries(agentSpanAttributes(ids));
        let span: Tracer.AnySpan | undefined = current;

        while (span?._tag === "Span") {
          for (const [key, value] of attributes) span.attribute(key, value);
          span = Option.getOrUndefined(span.parent);
        }
      }),
    ),
    Effect.ignore,
  );

export type SentryOptions = Sentry.NodeOptions;

const MODEL_CONTENT_ATTRIBUTES: ReadonlySet<string> = new Set([
  "agent.approval.request",
  "agent.approval.response",
  "agent.channel.delivery.input",
  "agent.session.title",
  "ai.documents",
  "ai.embedding",
  "ai.embeddings",
  "ai.input_messages",
  "ai.prompt",
  "ai.prompt.messages",
  "ai.prompt.toolChoice",
  "ai.prompt.tools",
  "ai.ranking",
  "ai.raw_prompting",
  "ai.response.files",
  "ai.response.object",
  "ai.response.reasoning",
  "ai.response.text",
  "ai.response.toolCalls",
  "ai.response.tool_calls",
  "ai.response.tool_results",
  "ai.search_results",
  "ai.texts",
  "ai.toolCall.args",
  "ai.toolCall.result",
  "ai.tool_calls",
  "ai.value",
  "ai.values",
  "gen_ai.embeddings.input",
  "gen_ai.input.messages",
  "gen_ai.memory.query.text",
  "gen_ai.memory.records",
  "gen_ai.output.messages",
  "gen_ai.prompt",
  "gen_ai.request.available_tools",
  "gen_ai.request.messages",
  "gen_ai.response.object",
  "gen_ai.response.text",
  "gen_ai.response.tool_calls",
  "gen_ai.system.message",
  "gen_ai.system_instructions",
  "gen_ai.text_completion",
  "gen_ai.tool.call.arguments",
  "gen_ai.tool.call.result",
  "gen_ai.tool.definitions",
  "gen_ai.tool.input",
  "gen_ai.tool.message",
  "gen_ai.tool.output",
]);

const DB_QUERY_TEXT = "db.query.text";

function namedForStatement<Span extends { name: string; attributes?: object }>(span: Span): Span {
  const attributes = span.attributes;

  const text =
    attributes !== undefined && DB_QUERY_TEXT in attributes ? attributes[DB_QUERY_TEXT] : undefined;

  return Predicate.isString(text) && text.length > 0 ? { ...span, name: text } : span;
}

function withoutModelContent<Attributes extends object>(attributes: Attributes): Attributes {
  const kept = Object.entries(attributes).filter(([name]) => !MODEL_CONTENT_ATTRIBUTES.has(name));

  // SAFETY: only whole entries are dropped, and every attribute a span, a trace context, or a metric carries is optional.
  return scrubbedAttributes(Object.fromEntries(kept) as Attributes);
}

const AI_TOOL_ERROR = {
  MECHANISM: "auto.vercelai.channel",
  TOOL_TAG: "vercel.ai.tool.name",
  CALL_TAG: "vercel.ai.tool.callId",
} as const;

function isAnsweredToolError(event: ErrorEvent): boolean {
  return (
    event.tags?.[AI_TOOL_ERROR.TOOL_TAG] !== undefined &&
    (event.exception?.values ?? []).some(
      (value) => value.mechanism?.type === AI_TOOL_ERROR.MECHANISM,
    )
  );
}

const REFUSAL_CAUSE_DEPTH = 5;

function isRefusal(failure: Error, depth = 0): boolean {
  const { cause } = failure;

  return (
    Object.getPrototypeOf(failure) === Error.prototype &&
    Object.keys(failure).every((key) => key === "cause") &&
    depth < REFUSAL_CAUSE_DEPTH &&
    (cause === undefined || (cause instanceof Error && isRefusal(cause, depth + 1)))
  );
}

function dropAnsweredToolRefusals(event: ErrorEvent, hint: EventHint): ErrorEvent | null {
  const failure = hint.originalException;

  if (!isAnsweredToolError(event) || !(failure instanceof Error) || !isRefusal(failure))
    return event;
  const exception = event.exception?.values?.at(-1);
  addBreadcrumb({
    category: "ai.tool",
    level: "warning",
    message: `${String(event.tags?.[AI_TOOL_ERROR.TOOL_TAG])} failed: ${exception?.type ?? "Error"}: ${exception?.value ?? ""}`,
    data: {
      tool: event.tags?.[AI_TOOL_ERROR.TOOL_TAG],
      toolCallId: event.tags?.[AI_TOOL_ERROR.CALL_TAG],
    },
  });

  return null;
}

function scrubbedEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  const { request, contexts, breadcrumbs, exception } = event;
  const trace = contexts?.trace;

  return {
    ...event,
    ...(event.message !== undefined && { message: withoutPresignedGrants(event.message) }),
    ...(exception?.values && {
      exception: {
        ...exception,
        values: exception.values.map((value) =>
          value.value === undefined
            ? value
            : { ...value, value: withoutPresignedGrants(value.value) },
        ),
      },
    }),
    ...(request && {
      request: {
        ...request,
        ...(request.url !== undefined && { url: scrubbedUrl(request.url) }),
        ...(request.query_string !== undefined && {
          query_string: scrubbedQueryParams(request.query_string),
        }),
      },
    }),
    ...(trace?.data && {
      contexts: { ...contexts, trace: { ...trace, data: withoutModelContent(trace.data) } },
    }),
    ...(breadcrumbs && {
      breadcrumbs: breadcrumbs.map((crumb) => ({
        ...crumb,
        ...(crumb.message !== undefined && { message: withoutPresignedGrants(crumb.message) }),
        ...(crumb.data && { data: scrubbedAttributes(crumb.data) }),
      })),
    }),
  };
}

export function sentryOptions(): SentryOptions {
  const release = process.env[SENTRY_ENVIRONMENT.RELEASE];

  return {
    dsn: process.env[SENTRY_ENVIRONMENT.DSN],
    environment: process.env[SENTRY_ENVIRONMENT.DEPLOYMENT] ?? UNNAMED_DEPLOYMENT,
    ...(release ? { release } : undefined),
    tracesSampler: ({ name, inheritOrSampleWith }) => {
      if (SEND_ROOT_SPAN_NAMES.has(name)) return 1;

      if (isLowVolumeSpan(name)) return LOW_VOLUME_TRACES_SAMPLE_RATE;

      return inheritOrSampleWith(TRACES_SAMPLE_RATE);
    },
    dataCollection: { genAI: { inputs: false, outputs: false }, httpBodies: [] },
    beforeSend: (event, hint) => {
      const kept = dropAnsweredToolRefusals(event, hint);

      return kept && scrubbedEvent(kept);
    },
    beforeSendSpan: Sentry.withStreamedSpan((span) =>
      namedForStatement({ ...span, attributes: withoutModelContent(span.attributes) }),
    ),
    beforeSendLog: (log) => ({
      ...log,
      message: Predicate.isString(log.message) ? withoutPresignedGrants(log.message) : log.message,
      ...(log.attributes && { attributes: scrubbedAttributes(log.attributes) }),
    }),
    beforeSendMetric: (metric) => ({
      ...metric,
      ...(metric.attributes && { attributes: withoutModelContent(metric.attributes) }),
    }),
  };
}

const sentryTelemetry = Layer.mergeAll(
  Layer.succeed(Tracer.Tracer, Sentry.SentryEffectTracer),
  Layer.succeed(HttpMiddleware.SpanNameGenerator, httpServerSpanName),
  SentryEffectExternalSpanLayer,
  Sentry.SentryEffectMetricsLayer,
);

const ACCOUNT_KEY = "userId";

const SENTRY_USER_ID = "user.id";

const LOG_ORIGIN = { "sentry.origin": "auto.log.effect" } as const;

const SENTRY_LOG_METHOD = {
  Fatal: Sentry.logger.fatal,
  Error: Sentry.logger.error,
  Warn: Sentry.logger.warn,
  Info: Sentry.logger.info,
  Debug: Sentry.logger.debug,
  Trace: Sentry.logger.trace,
} as const;

function foldedLogMessage<Message>(message: Message): string {
  if (Predicate.isString(message)) return message;

  if (Arr.isArray(message) && message.length === 1) {
    const [only] = message;

    return Predicate.isString(only) ? only : JSON.stringify(only);
  }

  return JSON.stringify(message);
}

export const sentryLogger: Logger.Logger<unknown, void> = Logger.make(
  ({ fiber, logLevel, message }) => {
    if (logLevel === "All" || logLevel === "None") return;

    const { [ACCOUNT_KEY]: account, ...annotations } = fiber.getRef(
      References.CurrentLogAnnotations,
    );

    SENTRY_LOG_METHOD[logLevel](foldedLogMessage(message), {
      ...annotations,
      ...(Predicate.isString(account) ? { [SENTRY_USER_ID]: account } : undefined),
      ...instanceAttributes(),
      ...LOG_ORIGIN,
    });
  },
);

const REPORT_TAG_ATTRIBUTES: ReadonlySet<string> = new Set([
  "agentId",
  "conversationId",
  "turnId",
  "taskId",
  "sessionId",
  "sandboxSessionId",
  "failure",
  "reason",
]);

const TAG_VALUE_MAX_LENGTH = 200;

type ReportedAttributes = Parameters<Parameters<typeof ErrorReporter.make>[0]>[0]["attributes"];

type SentryExtras = Parameters<typeof Sentry.setExtras>[0];

type ReportContextResult = {
  tags: Record<string, string>;
  extra: SentryExtras;
  user?: { id: string };
};

function reportContext(
  { [ACCOUNT_KEY]: reported, ...attributes }: ReportedAttributes,
  annotations: ReportedAttributes,
): ReportContextResult {
  const tags: Record<string, string> = {};
  const extra: SentryExtras = {};
  const account = Predicate.isString(reported) ? reported : annotations[ACCOUNT_KEY];

  for (const [name, value] of Object.entries(attributes)) {
    const text =
      Predicate.isString(value) || Predicate.isNumber(value) || Predicate.isBoolean(value)
        ? String(value)
        : undefined;

    if (!REPORT_TAG_ATTRIBUTES.has(name) || text === undefined) extra[name] = value;
    else {
      tags[name] = text.slice(0, TAG_VALUE_MAX_LENGTH);

      if (text.length > TAG_VALUE_MAX_LENGTH) extra[name] = value;
    }
  }

  return { tags, extra, ...(Predicate.isString(account) ? { user: { id: account } } : undefined) };
}

const sentryErrorReporter = ErrorReporter.make(({ error, severity, attributes, fiber }) => {
  Sentry.captureException(error, {
    mechanism: { type: "auto.function.effect.error_reporter", handled: false },
    captureContext: {
      level: severity === "Fatal" || severity === "Warn" ? SEVERITY_LEVEL[severity] : "error",
      ...reportContext(attributes, fiber.getRef(References.CurrentLogAnnotations)),
    },
  });
});

const sentryReporting = ErrorReporter.layer([sentryErrorReporter], { mergeWithExisting: true });

export function sentryLayer(options: SentryOptions = sentryOptions()): Layer.Layer<never> {
  const started = Layer.effectDiscard(
    Effect.sync(() => {
      const client = Sentry.init({
        ...options,
        profileSessionSampleRate: 1,
        profileLifecycle: "trace",
        integrations: [
          Sentry.onUncaughtExceptionIntegration(),
          Sentry.onUnhandledRejectionIntegration(),
          nodeProfilingIntegration(),
        ],
      });

      client?.on("spanStart", (span) => {
        if (Sentry.getRootSpan(span) === span) span.setAttributes(instanceAttributes());
      });
    }),
  );

  return Layer.mergeAll(started, sentryReporting, sentryTelemetry);
}

const REQUEST_FLUSH_MS = 2_000;

export function sentryQueueSent(): Promise<boolean> {
  return Sentry.flush(REQUEST_FLUSH_MS);
}

export function sentryRunnerTrace(): Omit<RunnerTrace, "path"> | undefined {
  const options = Sentry.getClient()?.getOptions();

  if (options?.dsn === undefined || options.dsn === "") return undefined;
  const { "sentry-trace": sentryTrace, baggage } = Sentry.getTraceData();

  if (sentryTrace === undefined) return undefined;

  return {
    dsn: options.dsn,
    environment: options.environment ?? UNNAMED_DEPLOYMENT,
    ...(options.release === undefined ? undefined : { release: options.release }),
    sentryTrace,
    ...(baggage === undefined ? undefined : { baggage }),
  };
}

type WebFetch = (request: Request) => Promise<Response>;

export function sentryReportedFetch(
  fetch: WebFetch,
  keepAwake: (sending: Promise<boolean>) => void,
): WebFetch {
  return async (request) => {
    const first = coldStart === undefined;

    if (first) coldStart = true;

    try {
      return await fetch(request);
    } catch (failure) {
      Sentry.captureException(failure, {
        mechanism: { type: "auto.function.vercel", handled: false },
      });
      throw failure;
    } finally {
      if (first) coldStart = false;
      keepAwake(sentryQueueSent());
    }
  };
}

export function standReported<E, R>(
  run: (service: Effect.Effect<never, E, R>) => Promise<never>,
  service: Effect.Effect<never, E, R>,
): Promise<void> {
  let ran = false;

  const reported = Effect.suspend(() => {
    ran = true;

    return Effect.withErrorReporting(service);
  });

  return run(reported).catch((error) => {
    if (!ran) Sentry.captureException(error, { mechanism: PROMISE_EDGE_MECHANISM });
  });
}

const CRON_DURATION_METRIC = "app.cron.duration_ms";

const CHECK_IN_FLUSH_MS = 2_000;

const checkInDelivered = Effect.asVoid(Effect.promise(() => Sentry.flush(CHECK_IN_FLUSH_MS)));

function monitorConfig(monitor: CronMonitor): MonitorConfig {
  return {
    schedule: { type: "crontab", value: monitor.crontab },
    checkinMargin: monitor.checkInMarginMinutes,
    maxRuntime: monitor.maxRuntimeMinutes,
    failureIssueThreshold: monitor.failuresBeforeIssue,
    timezone: "Etc/UTC",
  };
}

export function sentryCronCheckIns(monitor: CronMonitor) {
  const config = monitorConfig(monitor);

  return {
    run: <A, E, R>(job: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
      Effect.gen(function* () {
        const began = yield* Clock.monotonicTimeNanos;

        const checkInId = yield* Effect.sync(() =>
          Sentry.captureCheckIn({ monitorSlug: monitor.slug, status: "in_progress" }, config),
        );

        return yield* Effect.onExit(job, (exit) =>
          Effect.map(Clock.monotonicTimeNanos, (ended) => {
            const status = Exit.isSuccess(exit) ? "ok" : "error";
            Sentry.captureCheckIn({ checkInId, monitorSlug: monitor.slug, status }, config);
            Sentry.metrics.distribution(
              CRON_DURATION_METRIC,
              Duration.toMillis(Duration.nanos(ended - began)),
              { unit: "millisecond", attributes: { slug: monitor.slug, status } },
            );
          }).pipe(Effect.andThen(checkInDelivered)),
        );
      }),
  };
}
