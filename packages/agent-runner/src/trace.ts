import * as Sentry from "@sentry/node";
import { Context, Effect, type Scope } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type { Harness, RunnerMessage, RunnerTrace } from "./protocol.js";

export const RUNNER_SPAN = {
  STARTUP: "runner/startup",
  CONFIG: "runner/config",
  MCP_RELAY: "runner/mcpRelay",
  CLI: "runner/cli",
  HANDSHAKE: "runner/handshake",
  FIRST_REQUEST: "runner/firstRequest",
} as const;

type RunnerSpan = (typeof RUNNER_SPAN)[keyof typeof RUNNER_SPAN];

const ATTRIBUTE = {
  HARNESS: "harness",
  PATH: "path",
} as const;

const KEPT_ATTRIBUTES: ReadonlySet<string> = new Set(Object.values(ATTRIBUTE));

const SENTRY_ATTRIBUTE_PREFIX = "sentry.";

const FLUSH_MS = 1_000;

const CLAUDE_REQUESTING = "requesting";

const CODEX_TURN_STARTED = "turn/started";

export interface LaunchTrace {
  readonly traced: <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R | HttpClient.HttpClient>;
  readonly headers: Readonly<Record<string, string>>;
  readonly step: <A, E, R>(
    name: RunnerSpan,
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R>;
  readonly taken: Effect.Effect<void>;
  readonly observe: (message: RunnerMessage) => Effect.Effect<void>;
}

const UNTRACED: LaunchTrace = {
  traced: (effect) => effect,
  headers: {},
  step: (_name, effect) => effect,
  taken: Effect.void,
  observe: () => Effect.void,
};

function keptAttributes<Attributes extends Record<string, unknown>>(
  attributes: Attributes,
): Attributes {
  // SAFETY: a subset of the attributes' own entries, each kept as it was.
  return Object.fromEntries(
    Object.entries(attributes).filter(
      ([key]) => KEPT_ATTRIBUTES.has(key) || key.startsWith(SENTRY_ATTRIBUTE_PREFIX),
    ),
  ) as Attributes;
}

function sentryOptions(
  trace: RunnerTrace,
  profiling: ProfilingNode | undefined,
): Sentry.NodeOptions {
  return {
    dsn: trace.dsn,
    environment: trace.environment,
    ...(trace.release === undefined ? undefined : { release: trace.release }),
    defaultIntegrations: false,
    integrations: profiling === undefined ? [] : [profiling.nodeProfilingIntegration()],
    profileSessionSampleRate: 1,
    profileLifecycle: "trace",
    enableRuntimeChannelInjection: false,
    sendClientReports: false,
    tracesSampler: ({ inheritOrSampleWith }) => inheritOrSampleWith(0),
    beforeSend: () => null,
    beforeSendSpan: (span) => ({ ...span, attributes: keptAttributes(span.attributes) }),
  };
}

type ProfilingNode = typeof import("@sentry/profiling-node");

export const ProfilerImport = Context.Reference<() => Promise<ProfilingNode>>(
  "@repo/agent-runner/ProfilerImport",
  { defaultValue: () => () => import("@sentry/profiling-node") },
);

const loadedProfiler: Effect.Effect<ProfilingNode | undefined> = Effect.flatMap(
  ProfilerImport,
  (importProfiler) =>
    Effect.tryPromise({
      try: importProfiler,
      catch: (cause) => (cause instanceof Error ? cause.message.split("\n", 1)[0] : String(cause)),
    }),
).pipe(
  Effect.catch((why) =>
    Effect.as(
      Effect.logWarning(`agent-runner: the startup is traced without a profile: ${why}`),
      undefined,
    ),
  ),
);

function isModelRequest(message: RunnerMessage): boolean {
  if ("method" in message) return message.method === CODEX_TURN_STARTED;

  return (
    message.type === "system" &&
    message.subtype === "status" &&
    message.status === CLAUDE_REQUESTING
  );
}

interface Startup {
  readonly span: Sentry.Span;
  readonly attributes: Readonly<Record<string, string>>;
  firstRequest: Sentry.Span | undefined;
  requested: boolean;
}

function childSpan(
  startup: Startup,
  name: RunnerSpan,
  parentSpan = startup.span,
  startTime?: number,
) {
  return Sentry.startInactiveSpan({
    name,
    parentSpan,
    attributes: startup.attributes,
    ...(startTime === undefined ? undefined : { startTime }),
  });
}

function endStartup(startup: Startup): void {
  startup.firstRequest?.end();
  startup.span.end();
}

function observed(startup: Startup, message: RunnerMessage): boolean {
  if (startup.firstRequest === undefined || startup.requested || !isModelRequest(message))
    return false;
  startup.requested = true;
  endStartup(startup);

  return true;
}

function begunStartup(
  trace: RunnerTrace,
  harness: Harness,
  profiling: ProfilingNode | undefined,
): Startup {
  Sentry.init(sentryOptions(trace, profiling));

  const attributes = {
    [ATTRIBUTE.HARNESS]: harness,
    ...(trace.path === undefined ? undefined : { [ATTRIBUTE.PATH]: trace.path }),
  };

  const processStart = performance.timeOrigin;

  const span = Sentry.continueTrace(
    { sentryTrace: trace.sentryTrace, baggage: trace.baggage },
    () =>
      Sentry.withActiveSpan(null, () =>
        Sentry.startInactiveSpan({
          name: RUNNER_SPAN.STARTUP,
          startTime: processStart,
          attributes,
        }),
      ),
  );

  const startup: Startup = {
    span,
    attributes,
    firstRequest: undefined,
    requested: false,
  };

  childSpan(startup, RUNNER_SPAN.CONFIG, span, processStart).end();

  return startup;
}

const flushed = Effect.asVoid(Effect.promise(() => Sentry.flush(FLUSH_MS)));

function tracedLaunch(startup: Startup): LaunchTrace {
  const headers: Record<string, string> = {};

  for (const [name, value] of Object.entries(
    Sentry.getTraceData({ span: startup.span, propagateTraceparent: true }),
  )) {
    if (value !== undefined) headers[name] = value;
  }

  return {
    traced: (effect) =>
      effect.pipe(
        Effect.updateService(HttpClient.HttpClient, (client) =>
          HttpClient.mapRequest(client, HttpClientRequest.setHeaders(headers)),
        ),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      ),
    headers,
    step: (name, effect) =>
      Effect.suspend(() => {
        const span = childSpan(startup, name);

        return Effect.ensuring(
          effect,
          Effect.sync(() => span.end()),
        );
      }),
    taken: Effect.sync(() => {
      if (startup.firstRequest !== undefined) return;
      startup.firstRequest = childSpan(startup, RUNNER_SPAN.FIRST_REQUEST);
    }),
    observe: (message) =>
      Effect.suspend(() =>
        observed(startup, message) ? Effect.asVoid(Effect.forkDetach(flushed)) : Effect.void,
      ),
  };
}

export const launchTrace = (
  trace: RunnerTrace | undefined,
  harness: Harness,
): Effect.Effect<LaunchTrace, never, Scope.Scope> =>
  trace === undefined
    ? Effect.succeed(UNTRACED)
    : Effect.map(
        Effect.acquireRelease(
          Effect.map(loadedProfiler, (profiling) => begunStartup(trace, harness, profiling)),
          (startup) =>
            Effect.andThen(
              Effect.sync(() => endStartup(startup)),
              flushed,
            ),
        ),
        tracedLaunch,
      );
