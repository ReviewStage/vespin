import * as Sentry from "@sentry/node";
import { Context, Effect, Schema, type Scope } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { toolNameOf } from "./gemini-permissions.js";
import { AGY_PIN, CLAUDE_CODE_PIN, CODEX_PIN, CURSOR_SDK_PIN } from "./pins.js";
import {
  GEMINI_SESSION_UPDATE,
  GEMINI_UPDATE,
  type GeminiNotification,
  type Harness,
  RUNNER_HARNESS,
  type RunnerMessage,
  type RunnerTrace,
} from "./protocol.js";

export const RUNNER_SPAN = {
  STARTUP: "runner/startup",
  CONFIG: "runner/config",
  MCP_RELAY: "runner/mcpRelay",
  CLI: "runner/cli",
  HANDSHAKE: "runner/handshake",
  FIRST_REQUEST: "runner/firstRequest",
  FIRST_CHUNK: "runner/firstChunk",
  TOOL_START: "runner/toolStart",
} as const;

type RunnerSpan = (typeof RUNNER_SPAN)[keyof typeof RUNNER_SPAN];

const ATTRIBUTE = {
  HARNESS: "harness",
  HARNESS_VERSION: "harness_version",
  PATH: "path",
  INPUT_TOKENS: "input_tokens",
  TOOL: "tool",
  TOOL_REACHED: "tool_reached",
} as const;

const KEPT_ATTRIBUTES: ReadonlySet<string> = new Set(Object.values(ATTRIBUTE));

const HARNESS_VERSION: Readonly<Record<Harness, string>> = {
  [RUNNER_HARNESS.CLAUDE_CODE]: CLAUDE_CODE_PIN.VERSION,
  [RUNNER_HARNESS.CODEX]: CODEX_PIN.VERSION,
  [RUNNER_HARNESS.CURSOR]: CURSOR_SDK_PIN.VERSION,
  [RUNNER_HARNESS.GEMINI]: AGY_PIN.VERSION,
};

const SENTRY_ATTRIBUTE_PREFIX = "sentry.";

const FLUSH_MS = 1_000;

const CLAUDE_REQUESTING = "requesting";

const CODEX_TURN_STARTED = "turn/started";

const CLAUDE_STREAM_EVENT = "stream_event";

const CLAUDE_RESULT = "result";

const CLAUDE_STREAMED = {
  MESSAGE_START: "message_start",
  CONTENT_BLOCK_START: "content_block_start",
} as const;

const TOOL_CLASS = { MCP: "mcp", BUILT_IN: "built_in" } as const;

const AGY_LAZY_MCP_TOOL = "call_mcp_tool";

const AGY_MCP_TOOL_PREFIX = "mcp_";

const AGY_TOOL_STATUS = { PENDING: "pending", RUNNING: "in_progress" } as const;

const AGY_TOOL_UNDER_WAY: ReadonlySet<string> = new Set(Object.values(AGY_TOOL_STATUS));

const TOOL_UNSTARTED = "the launch ended before agy started the tool";

const GeminiToolCallSchema = Schema.Struct({
  sessionUpdate: Schema.Literals([GEMINI_UPDATE.TOOL_CALL, GEMINI_UPDATE.TOOL_CALL_UPDATE]),
  toolCallId: Schema.String,
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
  title: Schema.optionalKey(Schema.NullOr(Schema.String)),
  status: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

type GeminiToolCall = typeof GeminiToolCallSchema.Type;

const isGeminiToolCall = Schema.is(GeminiToolCallSchema);

const isGeminiUsage = Schema.is(
  Schema.Struct({ sessionUpdate: Schema.Literal(GEMINI_UPDATE.USAGE_UPDATE), used: Schema.Number }),
);

const isClaudeBlockStart = Schema.is(
  Schema.Struct({
    type: Schema.Literal(CLAUDE_STREAM_EVENT),
    parent_tool_use_id: Schema.Null,
    event: Schema.Struct({ type: Schema.Literal(CLAUDE_STREAMED.CONTENT_BLOCK_START) }),
  }),
);

const OptionalTokens = Schema.optionalKey(Schema.NullOr(Schema.Number));

const isClaudeRequestStart = Schema.is(
  Schema.Struct({
    type: Schema.Literal(CLAUDE_STREAM_EVENT),
    parent_tool_use_id: Schema.Null,
    event: Schema.Struct({
      type: Schema.Literal(CLAUDE_STREAMED.MESSAGE_START),
      message: Schema.Struct({
        usage: Schema.Struct({
          input_tokens: Schema.Number,
          cache_read_input_tokens: OptionalTokens,
          cache_creation_input_tokens: OptionalTokens,
        }),
      }),
    }),
  }),
);

const isGeminiModelOutput = Schema.is(
  Schema.Struct({
    sessionUpdate: Schema.Literals([
      GEMINI_UPDATE.AGENT_THOUGHT_CHUNK,
      GEMINI_UPDATE.AGENT_MESSAGE_CHUNK,
      GEMINI_UPDATE.TOOL_CALL,
    ]),
  }),
);

const SPAN_STATUS_ERROR = 2;

const PROMPT_UNANSWERED = "the prompt ended before the model streamed";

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
  readonly prompted: Effect.Effect<void>;
  readonly settled: Effect.Effect<void>;
  readonly observe: (message: RunnerMessage) => Effect.Effect<void>;
}

const UNTRACED: LaunchTrace = {
  traced: (effect) => effect,
  headers: {},
  step: (_name, effect) => effect,
  taken: Effect.void,
  prompted: Effect.void,
  settled: Effect.void,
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

const ProfilerImport = Context.Reference<() => Promise<ProfilingNode>>(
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

function isGeminiNotification(message: RunnerMessage): message is GeminiNotification {
  return "method" in message && message.method === GEMINI_SESSION_UPDATE;
}

function isFirstChunk(message: RunnerMessage): boolean {
  if (isGeminiNotification(message)) return isGeminiModelOutput(message.params.update);

  return isClaudeBlockStart(message);
}

function inputTokensOf(message: RunnerMessage): number | undefined {
  if (isGeminiNotification(message)) {
    const { update } = message.params;

    return isGeminiUsage(update) ? update.used : undefined;
  }

  if (!isClaudeRequestStart(message)) return undefined;
  const { usage } = message.event.message;

  return (
    usage.input_tokens +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0)
  );
}

function isClaudeResult(message: RunnerMessage): boolean {
  return "type" in message && message.type === CLAUDE_RESULT;
}

function isModelRequest(message: RunnerMessage): boolean {
  if ("method" in message) return message.method === CODEX_TURN_STARTED;

  return (
    message.type === "system" &&
    message.subtype === "status" &&
    message.status === CLAUDE_REQUESTING
  );
}

interface ToolWait {
  readonly span: Sentry.Span;
  runningAt: number | undefined;
}

interface Startup {
  readonly span: Sentry.Span;
  readonly harness: Harness;
  readonly attributes: Readonly<Record<string, string>>;
  firstRequest: Sentry.Span | undefined;
  requested: boolean;
  prompt: Sentry.Span | undefined;
  chunkedAt: number | undefined;
  chunkTokens: number | undefined;
  inputTokens: number | undefined;
  readonly tools: Map<string, ToolWait>;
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

function settledPrompt(startup: Startup): boolean {
  const { prompt, chunkedAt } = startup;

  if (prompt === undefined) return false;
  const tokens = startup.chunkTokens ?? startup.inputTokens;

  if (tokens !== undefined) prompt.setAttribute(ATTRIBUTE.INPUT_TOKENS, tokens);

  if (chunkedAt === undefined) {
    prompt.setStatus({ code: SPAN_STATUS_ERROR, message: PROMPT_UNANSWERED });
  }

  prompt.end(chunkedAt);
  startup.prompt = undefined;
  startup.chunkedAt = undefined;
  startup.chunkTokens = undefined;

  return true;
}

function unansweredLaunch(startup: Startup): void {
  settledPrompt(startup);

  if (startup.firstRequest === undefined || startup.requested) return;
  startup.requested = true;
  startup.firstRequest.setStatus({ code: SPAN_STATUS_ERROR, message: PROMPT_UNANSWERED });
  endStartup(startup);
}

function requestedFirst(startup: Startup): boolean {
  if (startup.firstRequest === undefined || startup.requested) return false;
  startup.requested = true;
  endStartup(startup);

  return true;
}

function startedRequest(startup: Startup, message: RunnerMessage): boolean {
  return isModelRequest(message) && requestedFirst(startup);
}

function nowMillis(): number {
  return performance.timeOrigin + performance.now();
}

function chunkedPrompt(startup: Startup, message: RunnerMessage): void {
  if (startup.prompt === undefined || startup.chunkedAt !== undefined || !isFirstChunk(message))
    return;
  startup.chunkedAt = nowMillis();
  startup.chunkTokens = startup.inputTokens;
}

function toolClassOf(name: string): (typeof TOOL_CLASS)[keyof typeof TOOL_CLASS] {
  return name === AGY_LAZY_MCP_TOOL || name.startsWith(AGY_MCP_TOOL_PREFIX)
    ? TOOL_CLASS.MCP
    : TOOL_CLASS.BUILT_IN;
}

function endedWait(waiting: ToolWait, settled: string): void {
  const { span, runningAt } = waiting;

  span.setAttribute(
    ATTRIBUTE.TOOL_REACHED,
    runningAt === undefined ? settled : AGY_TOOL_STATUS.RUNNING,
  );
  span.end(runningAt);
}

function startedWait(startup: Startup, update: GeminiToolCall, status: string): void {
  if (update.sessionUpdate !== GEMINI_UPDATE.TOOL_CALL || !AGY_TOOL_UNDER_WAY.has(status)) return;

  startup.tools.set(update.toolCallId, {
    span: Sentry.startInactiveSpan({
      name: RUNNER_SPAN.TOOL_START,
      parentSpan: startup.span,
      attributes: {
        ...startup.attributes,
        [ATTRIBUTE.TOOL]: toolClassOf(toolNameOf(update) ?? update.title ?? ""),
      },
      forceTransaction: true,
    }),
    runningAt: status === AGY_TOOL_STATUS.RUNNING ? nowMillis() : undefined,
  });
}

function movedTool(startup: Startup, message: RunnerMessage): void {
  if (!isGeminiNotification(message)) return;
  const { update } = message.params;

  if (!isGeminiToolCall(update)) return;
  const waiting = startup.tools.get(update.toolCallId);
  const status = update.status ?? undefined;

  if (status === undefined) return;

  if (waiting === undefined) {
    startedWait(startup, update, status);

    return;
  }

  if (AGY_TOOL_UNDER_WAY.has(status)) {
    waiting.runningAt =
      status === AGY_TOOL_STATUS.RUNNING ? (waiting.runningAt ?? nowMillis()) : undefined;

    return;
  }

  endedWait(waiting, status);
  startup.tools.delete(update.toolCallId);
}

function unstartedTools(startup: Startup): void {
  for (const waiting of startup.tools.values()) {
    if (waiting.runningAt === undefined) {
      waiting.span.setStatus({ code: SPAN_STATUS_ERROR, message: TOOL_UNSTARTED });
    }

    endedWait(waiting, AGY_TOOL_STATUS.PENDING);
  }

  startup.tools.clear();
}

function observed(startup: Startup, message: RunnerMessage): boolean {
  startup.inputTokens = inputTokensOf(message) ?? startup.inputTokens;
  chunkedPrompt(startup, message);
  movedTool(startup, message);
  const ended = isClaudeResult(message) && settledPrompt(startup);

  return startedRequest(startup, message) || ended;
}

function begunStartup(
  trace: RunnerTrace,
  harness: Harness,
  profiling: ProfilingNode | undefined,
): Startup {
  Sentry.init(sentryOptions(trace, profiling));

  const attributes = {
    [ATTRIBUTE.HARNESS]: harness,
    [ATTRIBUTE.HARNESS_VERSION]: HARNESS_VERSION[harness],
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
    harness,
    attributes,
    firstRequest: undefined,
    requested: false,
    prompt: undefined,
    chunkedAt: undefined,
    chunkTokens: undefined,
    inputTokens: undefined,
    tools: new Map(),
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
    prompted: Effect.suspend(() => {
      settledPrompt(startup);
      startup.prompt = Sentry.startInactiveSpan({
        name: RUNNER_SPAN.FIRST_CHUNK,
        parentSpan: startup.span,
        attributes: startup.attributes,
        forceTransaction: true,
      });

      return startup.harness === RUNNER_HARNESS.GEMINI && requestedFirst(startup)
        ? Effect.asVoid(Effect.forkDetach(flushed))
        : Effect.void;
    }),
    settled: Effect.suspend(() => {
      unansweredLaunch(startup);

      return Effect.asVoid(Effect.forkDetach(flushed));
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
              Effect.sync(() => {
                settledPrompt(startup);
                unstartedTools(startup);
                endStartup(startup);
              }),
              flushed,
            ),
        ),
        tracedLaunch,
      );
