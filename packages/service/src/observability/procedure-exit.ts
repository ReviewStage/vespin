import { getOpenAPIMeta } from "@orpc/openapi";
import { type AnyProcedure, ORPCError } from "@orpc/server";
import * as Sentry from "@sentry/effect";
import { Cause, Clock, Duration, Effect, Exit, Option, Schema, type Tracer } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { HOSTED_ERROR_STATUS } from "../orpc/errors.js";

const PROCEDURE_METRIC = {
  DURATION: "app.orpc.duration_ms",
  RESPONSES: "app.orpc.responses",
} as const;

const SLOW_MS = 1_000;

const CLIENT_CLOSED_REQUEST = 499;

const DEFECT_CODE = "INTERNAL_SERVER_ERROR";

interface Settled {
  readonly status: number;
  readonly errorCode?: string;
}

interface ProcedureCall {
  readonly name: string;
  readonly procedure: AnyProcedure;
  readonly span: Tracer.Span;
  readonly held: boolean;
  readonly userId: () => Option.Option<string>;
  readonly workspaceId: () => Option.Option<string>;
}

const ERROR_STATUS = new Map<string, number>(Object.entries(HOSTED_ERROR_STATUS));

const statedStatus = Schema.decodeUnknownOption(Schema.Struct({ status: Schema.Number }));

function answeredStatus(
  procedure: AnyProcedure,
  stated: Option.Option<{ readonly status: number }>,
): number {
  const route = getOpenAPIMeta(procedure);

  if (route?.outputStructure === "detailed" && Option.isSome(stated)) return stated.value.status;

  return route?.successStatus ?? HOSTED_HTTP_STATUS.OK;
}

function failedAs(cause: Cause.Cause<unknown>): Settled {
  if (Cause.hasInterruptsOnly(cause)) return { status: CLIENT_CLOSED_REQUEST };
  const failure = Cause.squash(cause);
  const status = failure instanceof ORPCError ? ERROR_STATUS.get(failure.code) : undefined;

  return failure instanceof ORPCError && status !== undefined
    ? { status, errorCode: failure.code }
    : { status: HOSTED_HTTP_STATUS.INTERNAL_ERROR, errorCode: DEFECT_CODE };
}

function logLevelOf(status: number, slow: boolean, sampled: boolean) {
  if (status >= HOSTED_HTTP_STATUS.INTERNAL_ERROR) return "Error";

  if (slow || (status >= HOSTED_HTTP_STATUS.BAD_REQUEST && status !== CLIENT_CLOSED_REQUEST)) {
    return "Warn";
  }

  return sampled ? "Info" : undefined;
}

const procedureExited = Effect.fnUntraced(function* (
  { name, procedure, span, held, userId, workspaceId }: ProcedureCall,
  durationMs: number,
  exit: Exit.Exit<{ readonly output: unknown }, unknown>,
) {
  const { status, errorCode }: Settled = Exit.isSuccess(exit)
    ? { status: answeredStatus(procedure, statedStatus(exit.value.output)) }
    : failedAs(exit.cause);

  yield* Effect.sync(() => {
    Sentry.metrics.distribution(PROCEDURE_METRIC.DURATION, durationMs, {
      unit: "millisecond",
      attributes: { procedure: name, status },
    });
    Sentry.metrics.count(PROCEDURE_METRIC.RESPONSES, 1, {
      attributes: {
        procedure: name,
        status,
        ...(errorCode === undefined ? undefined : { error_code: errorCode }),
      },
    });
  });

  const level = logLevelOf(status, !held && durationMs > SLOW_MS, span.sampled);

  if (level === undefined) return;
  const caller = userId();
  const workspace = workspaceId();

  yield* Effect.logWithLevel(level)("request finished").pipe(
    Effect.annotateLogs({
      status,
      durationMs,
      ...(errorCode === undefined ? undefined : { errorCode }),
      ...(Option.isNone(caller) ? undefined : { userId: caller.value }),
      ...(Option.isNone(workspace) ? undefined : { workspaceId: workspace.value }),
    }),
  );
});

export function exitRecorded<A extends { readonly output: unknown }, E, R>(
  answered: Effect.Effect<A, E, R>,
  call: ProcedureCall,
): Effect.Effect<A, E, R> {
  return Effect.flatMap(Clock.monotonicTimeNanos, (startedAt) =>
    Effect.onExit(answered, (exit) =>
      Effect.flatMap(Clock.monotonicTimeNanos, (endedAt) =>
        procedureExited(call, Duration.toMillis(Duration.nanos(endedAt - startedAt)), exit),
      ),
    ),
  );
}
