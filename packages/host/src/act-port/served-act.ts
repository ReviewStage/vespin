import type { AnyProcedure } from "@orpc/server";
import { SENTRY_HOST_SPAN, SendSpans } from "@repo/features/sentry-tracing";
import { SentSendTrace } from "@repo/sync/send-trace";
import { Context } from "effect";
import type { ActPortCallContext } from "../contract/index.js";
import { ActPress } from "../open-address.js";
import { type ActPortContext, isRefusal, refusedBy } from "./base.js";

export async function servedAct<Sender, Answer>(
  act: {
    readonly context: ActPortContext<Sender>;
    readonly procedure: AnyProcedure;
    readonly sent: ActPortCallContext;
  },
  serve: (context: ActPortContext<Sender>) => Promise<Answer>,
): Promise<Answer> {
  const { context, procedure, sent } = act;
  const startSpan = Context.get(context["effect/context"], SendSpans);
  const span = sent.trace === undefined ? undefined : startSpan(sent.trace, SENTRY_HOST_SPAN.ACT);

  const services = context["effect/context"].pipe(
    Context.add(SentSendTrace, span?.trace ?? sent.trace),
    Context.add(ActPress, sent.press),
  );

  let failed = true;

  try {
    const answered = await serve({ ...context, "effect/context": services });
    failed = false;

    return answered;
  } catch (error) {
    if (isRefusal(error)) throw error;
    console.error("An act failed on the act port.", error);
    throw refusedBy(procedure, error);
  } finally {
    span?.end(failed);
  }
}
