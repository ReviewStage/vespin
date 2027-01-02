import { SENTRY_SEND_OP, type SentrySendSpan } from "@repo/features/sentry-tracing";
import type { SendTrace } from "@repo/sync/send-trace";
import { generateSentryTraceHeader } from "@sentry/core";

export type SendTracer = <A>(
  name: SentrySendSpan,
  send: (trace: SendTrace | undefined) => Promise<A>,
) => Promise<A>;

export interface SendTracingSdk {
  readonly startNewTrace: <T>(callback: () => T) => T;
  readonly startSpan: <T>(options: { name: string; op: string }, callback: () => T) => T;
  readonly getTraceData: () => { readonly "sentry-trace"?: string; readonly baggage?: string };
}

let tracer: SendTracer | undefined;

export function sentrySendTracer(sdk: SendTracingSdk): SendTracer {
  return (name, send) =>
    sdk.startNewTrace(() =>
      sdk.startSpan({ name, op: SENTRY_SEND_OP }, () => {
        const { "sentry-trace": sentryTrace, baggage } = sdk.getTraceData();

        return send(
          sentryTrace === undefined
            ? undefined
            : { sentryTrace, ...(baggage === undefined ? undefined : { baggage }) },
        );
      }),
    );
}

export const earlySendTracer: SendTracer = (_name, send) =>
  send({ sentryTrace: generateSentryTraceHeader(undefined, undefined, true) });

export function installSendTracer(installed: SendTracer): () => void {
  tracer = installed;

  return () => {
    if (tracer === installed) tracer = undefined;
  };
}

export function tracedSend<A>(
  name: SentrySendSpan | undefined,
  send: (trace: SendTrace | undefined) => Promise<A>,
): Promise<A> {
  if (name === undefined || tracer === undefined) return send(undefined);

  return tracer(name, send);
}
