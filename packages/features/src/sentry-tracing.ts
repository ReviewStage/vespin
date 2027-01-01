import type { TracesSamplerSamplingContext } from "@sentry/core";
import { Context, Predicate } from "effect";
import { escapePattern } from "./text-escape.js";

export const SENTRY_TRACES_SAMPLE_RATE = 0.1;

export const SENTRY_PROFILING = {
  profileSessionSampleRate: 0.1,
  profileLifecycle: "manual",
} as const;

const SENTRY_IPC_URL_PREFIX = "sentry-ipc://";

export function sentryTracesRequest(url: string): boolean {
  return !url.toLowerCase().startsWith(SENTRY_IPC_URL_PREFIX);
}

export function apiTracePropagationTargets(origin: string): RegExp[] {
  return [new RegExp(`^${escapePattern(origin)}/api(?=/)`, "u")];
}

export const SENTRY_SEND_SPAN = {
  AGENT_START: "agent.start",
  TASK_START: "task.start",
  AGENT_SEND: "agent.send",
  AGENT_QUEUE: "agent.queue",
  LOCAL_TERMINAL_OPEN: "terminal.local.open",
} as const;

export type SentrySendSpan = (typeof SENTRY_SEND_SPAN)[keyof typeof SENTRY_SEND_SPAN];

export const SENTRY_SEND_OP = "ui.action.send";

export const SENTRY_TRACE_HEADER = {
  TRACE: "sentry-trace",
  BAGGAGE: "baggage",
} as const;

export const SENTRY_MIRROR_SPAN = {
  ATTEMPT: "mirror.attempt",
  PREFETCH: "mirror.prefetch",
  TUNNEL: "mirror.tunnel",
  HEADER: "mirror.header",
  WORKTREE: "mirror.worktree",
  LIST: "mirror.list",
  MATCH: "mirror.match",
} as const;

export const SENTRY_LAUNCH_SPAN = {
  FIRST_PAINT: "launch.first_paint",
} as const;

export const SENTRY_SURFACE_SPAN = {
  OPEN: "surface.open",
} as const;

export const SENTRY_WINDOW_SPAN = {
  FIRST_PAINT: "window.first_paint",
  FIRST_USABLE: "window.first_usable",
} as const;

const KEPT_SPAN_NAMES: ReadonlySet<string> = new Set([
  ...Object.values(SENTRY_SEND_SPAN),
  SENTRY_MIRROR_SPAN.ATTEMPT,
  SENTRY_MIRROR_SPAN.PREFETCH,
  SENTRY_LAUNCH_SPAN.FIRST_PAINT,
  SENTRY_SURFACE_SPAN.OPEN,
  ...Object.values(SENTRY_WINDOW_SPAN),
]);

export function sentryTracesSampler({
  name,
  inheritOrSampleWith,
}: TracesSamplerSamplingContext): number {
  return KEPT_SPAN_NAMES.has(name) ? 1 : inheritOrSampleWith(SENTRY_TRACES_SAMPLE_RATE);
}

export const SENTRY_TRACE_PATTERN = /^([0-9a-f]{32})-([0-9a-f]{16})-([01])$/;

export interface SendTrace {
  readonly sentryTrace: string;
  readonly baggage?: string | undefined;
}

export const SentSendTrace = Context.Reference<SendTrace | undefined>(
  "@repo/features/SentSendTrace",
  { defaultValue: () => undefined },
);

export function sendTraceHeaders(trace: SendTrace) {
  return {
    [SENTRY_TRACE_HEADER.TRACE]: trace.sentryTrace,
    ...(trace.baggage === undefined ? undefined : { [SENTRY_TRACE_HEADER.BAGGAGE]: trace.baggage }),
  } satisfies Readonly<Record<string, string>>;
}

export function sendTraceOf(
  headers: Readonly<Record<string, string | readonly string[] | undefined>>,
): SendTrace | undefined {
  const sentryTrace = headers[SENTRY_TRACE_HEADER.TRACE];
  const baggage = headers[SENTRY_TRACE_HEADER.BAGGAGE];

  if (!Predicate.isString(sentryTrace)) return undefined;

  return { sentryTrace, ...(Predicate.isString(baggage) ? { baggage } : undefined) };
}

const SENTRY_LOOP_STALL_ATTRIBUTE = "main.loop_stall_ms";

const HTTP_CLIENT_OP = "http.client";

interface TimedSpan {
  readonly start_timestamp: number;
  readonly end_timestamp?: number;
  readonly attributes?: { readonly "sentry.op"?: unknown };
}

export function spanWithLoopStall<Span extends TimedSpan>(
  span: Span,
  worstWithin: (from: number, to: number) => number,
): Span {
  const ended = span.end_timestamp;

  if (ended === undefined || span.attributes?.["sentry.op"] !== HTTP_CLIENT_OP) return span;
  const stalledMs = worstWithin(span.start_timestamp * 1_000, ended * 1_000);

  return { ...span, attributes: { ...span.attributes, [SENTRY_LOOP_STALL_ATTRIBUTE]: stalledMs } };
}
