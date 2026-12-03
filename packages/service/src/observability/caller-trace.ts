import { SENTRY_TRACE_HEADER } from "@repo/features/sentry-tracing";
import { continueTrace, getCurrentScope } from "@sentry/effect/server";
import { Option, Tracer } from "effect";
import { Headers, HttpTraceContext } from "effect/http";

const TRACEPARENT = "traceparent";

function sentryParent(headers: Headers.Headers): Option.Option<Tracer.ExternalSpan> {
  const sentryTrace = headers[SENTRY_TRACE_HEADER.TRACE];

  if (sentryTrace === undefined) return Option.none();
  const baggage = headers[SENTRY_TRACE_HEADER.BAGGAGE];

  const continued = continueTrace({ sentryTrace, baggage }, () =>
    getCurrentScope().getPropagationContext(),
  );

  const { traceId, parentSpanId, sampled } = continued;

  if (parentSpanId === undefined || sampled === undefined) return Option.none();

  return Option.some(Tracer.externalSpan({ traceId, spanId: parentSpanId, sampled }));
}

export function callerTrace(headers: Headers.Headers): Option.Option<Tracer.ExternalSpan> {
  return Option.orElse(sentryParent(headers), () => HttpTraceContext.w3c(headers));
}

function traceparentOf({ traceId, spanId, sampled }: Tracer.ExternalSpan): string {
  return `00-${traceId}-${spanId}-${sampled ? "01" : "00"}`;
}

export function withSentryTraceparent(request: Request): Request {
  const parent = sentryParent(Headers.fromInput(request.headers));

  if (Option.isNone(parent)) return request;
  const headers = new globalThis.Headers(request.headers);
  headers.set(TRACEPARENT, traceparentOf(parent.value));

  return new Request(request, { headers });
}
