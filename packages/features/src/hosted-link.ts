import {
  type Client,
  createORPCClient,
  isORPCErrorJson,
  MalformedResponseError,
  ORPCError,
} from "@orpc/client";
import type {
  ErrorMap,
  InferSchemaInput,
  ORPCErrorFromErrorMap,
  ProcedureContract,
} from "@orpc/contract";
import { createEffectClient, type EffectClient } from "@orpc/experimental-effect";
import { OpenAPILink } from "@orpc/openapi/fetch";
import { type SendTrace, SentSendTrace } from "@repo/sync/send-trace";
import { HTTP_METHOD, HTTP_STATUS, type HttpMethod, type UnparsedWireValue } from "@repo/wire";
import {
  Cause,
  Clock,
  type Context,
  Data,
  Duration,
  Effect,
  Exit,
  Predicate,
  Random,
  Result,
  Schema,
  Tracer,
} from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  type AccountCallEffects,
  accountCall,
  CALL_FAULT,
  type CallAnswer,
  type CallCredential,
  type CallRequest,
  callAnswered,
  DEADLINE_ERROR_NAME,
  sendInSession,
} from "./account-call.js";
import { MAC_PRESENCE } from "./agent-wire.js";
import { HOSTED_REFUSAL_DATA, refusalCarriesData } from "./contract/errors.js";
import { hostedContract } from "./contract/index.js";
import { outputWireSchema, refusalDeclared } from "./contract/output-schema.js";
import { FAILURE_FACT, type FailureFacts } from "./failure-facts.js";
import type { Merged } from "./hosted-failure.js";
import { type LIVE_POLL, LIVE_READ_HOLD } from "./live-wire.js";
import {
  SENTRY_HOST_SPAN,
  SENTRY_TRACE_PATTERN,
  SENTRY_TRACES_SAMPLE_RATE,
  SendSpans,
  sendTraceHeaders,
} from "./sentry-tracing.js";
import {
  HOSTED_API_ERROR,
  type HostedApiError,
  hostedErrorSchema,
  IDEMPOTENCY_KEY,
  readServiceAnswer,
} from "./service-wire.js";

export const HOSTED_DEADLINE = {
  USUAL: "usual",
  HELD: "held",
  LIVE: "live",
  WHOLE: "whole",
  STEER: "steer",
  START: "start",
  BROWSER_OPEN: "browser-open",
  PRESENCE: "presence",
} as const;

export type HostedDeadline = (typeof HOSTED_DEADLINE)[keyof typeof HOSTED_DEADLINE];

const LIVE_TRIP_MS = 10_000;

const LONG_DEADLINE_MS = {
  [HOSTED_DEADLINE.HELD]: 35_000,
  [HOSTED_DEADLINE.LIVE]: Duration.toMillis(LIVE_READ_HOLD) + LIVE_TRIP_MS,
  [HOSTED_DEADLINE.WHOLE]: 60_000,
  [HOSTED_DEADLINE.STEER]: 45_000,
  [HOSTED_DEADLINE.START]: 120_000,
  [HOSTED_DEADLINE.BROWSER_OPEN]: 120_000,
  [HOSTED_DEADLINE.PRESENCE]: MAC_PRESENCE.READ_TIMEOUT_MS,
} as const satisfies Record<Exclude<HostedDeadline, typeof HOSTED_DEADLINE.USUAL>, number>;

const UNDECLARED_CODE = "UNDECLARED";

const NANOS_PER_MILLI = 1_000_000;

const CONTENT_TYPE_HEADER = "content-type";

const UNNAMED_READ_FAILURE = "Error";

interface HostedLinkContext {
  readonly services: Context.Context<HttpClient.HttpClient>;
  readonly deadline: HostedDeadline;
  readonly idempotencyKey?: string;
  readonly trace?: SendTrace;
}

function sendParent(trace: SendTrace): Tracer.ExternalSpan | undefined {
  const named = SENTRY_TRACE_PATTERN.exec(trace.sentryTrace.trim());

  if (named === null) return undefined;
  const [, traceId, spanId, sampled] = named;

  if (traceId === undefined || spanId === undefined) return undefined;

  return Tracer.externalSpan({ traceId, spanId, sampled: sampled === "1" });
}

type RefusalWithData = keyof typeof HOSTED_REFUSAL_DATA;

type HostedRefusalData = Merged<(typeof HOSTED_REFUSAL_DATA)[RefusalWithData]["Type"]>;

export class HostedRefused extends Data.TaggedError("HostedRefused")<{
  readonly refusal: HostedApiError;
  readonly data?: HostedRefusalData;
  readonly traceId?: string;
}> {}

const HOSTED_UNREAD = {
  BODY: "body-unread",
  OUTPUT: "output-unread",
} as const;

export class HostedUnanswered extends Data.TaggedError("HostedUnanswered")<{
  readonly fault?: (typeof CALL_FAULT)[keyof typeof CALL_FAULT];
  readonly unread?: (typeof HOSTED_UNREAD)[keyof typeof HOSTED_UNREAD];
  readonly errorName?: string;
  readonly status?: number;
  readonly code?: string;
  readonly traceId?: string;
}> {}

export type HostedFailure = HostedRefused | HostedUnanswered;

export function hostedFailureFacts(failed: HostedFailure): FailureFacts {
  const { traceId } = failed;
  const trace = traceId === undefined ? undefined : { traceId };

  if (Predicate.isTagged(failed, "HostedRefused")) {
    const { refusal } = failed;

    if (refusal === HOSTED_API_ERROR.INVALID_TOKEN) {
      return {
        _tag: FAILURE_FACT.HOSTED_UNANSWERED,
        status: HTTP_STATUS.UNAUTHORIZED,
        code: refusal,
        ...trace,
      };
    }

    return { _tag: FAILURE_FACT.HOSTED_REFUSED, refusal, ...trace };
  }

  const { fault, unread, errorName, status } = failed;
  const code = failed.code ?? unread;

  return {
    _tag: FAILURE_FACT.HOSTED_UNANSWERED,
    ...(fault === undefined ? undefined : { fault }),
    ...(errorName === undefined ? undefined : { errorName }),
    ...(status === undefined ? undefined : { status }),
    ...(code === undefined ? undefined : { code }),
    ...trace,
  };
}

type HostedLinkError<Errors extends ErrorMap> = ORPCErrorFromErrorMap<Errors> | Error;

type HostedLinkClient<Router> =
  Router extends ProcedureContract<infer InputSchema, infer OutputSchema, infer Errors>
    ? Client<
        HostedLinkContext,
        InferSchemaInput<InputSchema>,
        InferSchemaInput<OutputSchema>,
        HostedLinkError<Errors>
      >
    : { readonly [Key in keyof Router]: HostedLinkClient<Router[Key]> };

export type HostedClient = EffectClient<HostedLinkClient<typeof hostedContract>>;

export type HostedProcedure<Input, Output, Failure = unknown> = (
  input: Input,
  options: { readonly context: HostedLinkContext },
) => Effect.Effect<Output, Failure>;

interface HostedClientOptions {
  baseUrl: string;
  credential: CallCredential;
  requestTimeoutMs?: number | undefined;
  inSession?: boolean | undefined;
}

const isJsonText = Schema.is(Schema.String);

function isHttpMethod(method: string | undefined): method is HttpMethod {
  return Object.values<string | undefined>(HTTP_METHOD).includes(method);
}

function callRequest(url: string, init: RequestInit): CallRequest {
  const method = init.method?.toUpperCase();

  if (!isHttpMethod(method)) throw new TypeError(`A hosted procedure cannot be asked by ${method}`);
  const body = init.body ?? undefined;

  if (body !== undefined && !isJsonText(body)) {
    throw new TypeError("A hosted procedure's body is JSON text");
  }

  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, name) => {
    if (name !== CONTENT_TYPE_HEADER) headers[name] = value;
  });

  return {
    method,
    path: url,
    ...(body === undefined ? undefined : { body }),
    ...(Object.keys(headers).length === 0 ? undefined : { headers }),
  };
}

function refusalOf(payload: UnparsedWireValue): HostedRefused | undefined {
  const refusal = Result.getOrUndefined(readServiceAnswer(hostedErrorSchema)(payload));

  if (refusal === undefined) return undefined;

  if (!refusalCarriesData(refusal)) return new HostedRefused({ refusal });

  const data: HostedRefusalData | undefined = Result.getOrUndefined(
    readServiceAnswer(HOSTED_REFUSAL_DATA[refusal])(payload),
  );

  const carried = data !== undefined && Object.keys(data).length > 0;

  return new HostedRefused({ refusal, ...(carried ? { data } : undefined) });
}

const isRefusedStatus = Schema.is(Schema.Struct({ status: Schema.Number }));

function declaredOnly<Failure>(
  path: readonly string[],
  error: Failure,
): Failure | HostedUnanswered {
  if (!(error instanceof ORPCError) || !(error.cause instanceof HostedRefused)) return error;
  const { refusal } = error.cause;

  if (refusalDeclared(path, refusal)) return error;
  const status = isRefusedStatus(error.data) ? error.data.status : undefined;

  return new HostedUnanswered({
    code: refusal,
    ...(status === undefined ? undefined : { status }),
  });
}

class BodyUnread extends Data.TaggedError("BodyUnread")<{
  readonly errorName: string;
}> {}

function rootErrorName(error: Error): string {
  const seen = new Set<Error>([error]);
  let root = error;

  while (root.cause instanceof Error && !seen.has(root.cause)) {
    root = root.cause;
    seen.add(root);
  }

  return root.name;
}

function textOf(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Effect.Effect<string, BodyUnread> {
  return Effect.gen(function* () {
    const decoder = new TextDecoder();
    let text = "";

    for (;;) {
      const { done, value } = yield* Effect.tryPromise({
        try: () => reader.read(),
        catch: (thrown) =>
          new BodyUnread({
            errorName: thrown instanceof Error ? rootErrorName(thrown) : UNNAMED_READ_FAILURE,
          }),
      });

      if (done) return text + decoder.decode();
      text += decoder.decode(value, { stream: true });
    }
  });
}

export function textWithin(
  response: Response,
  deadline: Duration.Duration,
): Effect.Effect<string, BodyUnread> {
  const reader = response.body?.getReader();

  if (reader === undefined) return Effect.succeed("");

  return textOf(reader).pipe(
    Effect.timeoutOrElse({
      duration: deadline,
      orElse: () =>
        Effect.andThen(
          Effect.forkDetach(Effect.ignore(Effect.tryPromise(() => reader.cancel()))),
          Effect.fail(new BodyUnread({ errorName: DEADLINE_ERROR_NAME })),
        ),
    }),
  );
}

function readWhole(
  send: AccountCallEffects["send"],
  request: CallRequest,
  budgetMs: number,
): Effect.Effect<
  { readonly answer: CallAnswer; readonly text?: string | BodyUnread },
  never,
  HttpClient.HttpClient
> {
  return Effect.gen(function* () {
    const startedAt = yield* Clock.monotonicTimeNanos;

    const answer = yield* send(request).pipe(
      Effect.timeoutOrElse({
        duration: Duration.millis(budgetMs),
        orElse: () =>
          Effect.succeed<CallAnswer>({ fault: CALL_FAULT.NETWORK, errorName: DEADLINE_ERROR_NAME }),
      }),
    );

    if (!callAnswered(answer)) return { answer };
    const spentMs = Number((yield* Clock.monotonicTimeNanos) - startedAt) / NANOS_PER_MILLI;
    const leftMs = Math.max(0, budgetMs - spentMs);

    const text = yield* Effect.catch(
      textWithin(answer.response, Duration.millis(leftMs)),
      Effect.succeed,
    );

    return { answer, text };
  });
}

async function sent(
  options: HostedClientOptions,
  url: string,
  init: RequestInit,
  context: HostedLinkContext,
): Promise<Response> {
  const call = accountCall({
    baseUrl: options.baseUrl,
    credential: options.credential,
    requestTimeoutMs:
      context.deadline === HOSTED_DEADLINE.USUAL
        ? options.requestTimeoutMs
        : LONG_DEADLINE_MS[context.deadline],
  });

  const send = options.inSession === true ? sendInSession(call, options.credential) : call.send;
  const request = callRequest(url, init);
  const { idempotencyKey, trace } = context;

  const keyed: CallRequest =
    idempotencyKey === undefined && trace === undefined
      ? request
      : {
          ...request,
          headers: {
            ...request.headers,
            ...(idempotencyKey === undefined
              ? undefined
              : { [IDEMPOTENCY_KEY.HEADER]: idempotencyKey }),
            ...(trace === undefined ? undefined : sendTraceHeaders(trace)),
          },
        };

  const exit = await Effect.runPromiseExitWith(context.services)(
    readWhole(send, keyed, call.requestTimeoutMs),
    init.signal ? { signal: init.signal } : undefined,
  );

  if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);
  const { answer, text } = exit.value;

  if (!callAnswered(answer)) {
    throw new HostedUnanswered({
      fault: answer.fault,
      ...(answer.errorName === undefined ? undefined : { errorName: answer.errorName }),
    });
  }

  const { response } = answer;

  if (text instanceof BodyUnread) {
    throw new HostedUnanswered({
      fault: CALL_FAULT.NETWORK,
      unread: HOSTED_UNREAD.BODY,
      errorName: text.errorName,
      status: response.status,
    });
  }

  return new Response(text, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export function hostedClient(options: HostedClientOptions): HostedClient {
  const link = new OpenAPILink<HostedLinkContext>(hostedContract, {
    fetch: (url, init, call) => sent(options, url, init, call.context),
    customErrorResponseBodyDecoder: (body, response) => {
      // SAFETY: the link's serializer read the body out of the response's JSON text.
      const refused = refusalOf(body as UnparsedWireValue);

      if (refused !== undefined) {
        return new ORPCError(refused.refusal, {
          cause: refused,
          data: { status: response.status },
        });
      }

      const code = isORPCErrorJson(body) ? body.code : undefined;

      const unanswered = new HostedUnanswered({
        status: response.status,
        ...(code === undefined ? undefined : { code }),
      });

      return new ORPCError(UNDECLARED_CODE, { cause: unanswered });
    },
    interceptors: [
      async ({ next, path }) => {
        const output = await next().catch((cause: unknown) => {
          throw declaredOnly(path, cause);
        });

        const wire = outputWireSchema(path);

        if (wire === undefined) return output;
        // SAFETY: the link's serializer read the output out of the response's JSON text.
        const read = readServiceAnswer(wire)(output as UnparsedWireValue);

        if (Result.isFailure(read)) throw new HostedUnanswered({ unread: HOSTED_UNREAD.OUTPUT });

        return read.success;
      },
    ],
  });

  return createEffectClient(createORPCClient<HostedLinkClient<typeof hostedContract>>(link));
}

function hostedFailureOf(cause: unknown): HostedFailure {
  if (cause instanceof HostedUnanswered) return cause;

  if (cause instanceof ORPCError && cause.cause instanceof HostedRefused) return cause.cause;

  if (cause instanceof ORPCError && cause.cause instanceof HostedUnanswered) return cause.cause;

  if (cause instanceof MalformedResponseError) {
    return new HostedUnanswered({ status: cause.response.status, errorName: cause.name });
  }

  return new HostedUnanswered(cause instanceof Error ? { errorName: cause.name } : {});
}

function traced(failed: HostedFailure, traceId: string): HostedFailure {
  if (Predicate.isTagged(failed, "HostedRefused")) {
    const { refusal, data } = failed;

    return new HostedRefused({ refusal, ...(data === undefined ? undefined : { data }), traceId });
  }

  const { fault, unread, errorName, status, code } = failed;

  return new HostedUnanswered({
    ...(fault === undefined ? undefined : { fault }),
    ...(unread === undefined ? undefined : { unread }),
    ...(errorName === undefined ? undefined : { errorName }),
    ...(status === undefined ? undefined : { status }),
    ...(code === undefined ? undefined : { code }),
    traceId,
  });
}

export function askHosted<Input, Output>(
  procedure: HostedProcedure<Input, Output>,
  input: Input,
  deadline: HostedDeadline = HOSTED_DEADLINE.USUAL,
  idempotencyKey?: string,
): Effect.Effect<Output, HostedFailure, HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const sent = yield* SentSendTrace;
    const startSpan = yield* SendSpans;

    const asked = (trace: SendTrace | undefined) =>
      Effect.gen(function* () {
        const parent = trace === undefined ? undefined : sendParent(trace);
        const sampled = parent?.sampled ?? (yield* Random.next) < SENTRY_TRACES_SAMPLE_RATE;

        const ask = Effect.gen(function* () {
          const span = yield* Effect.orDie(Effect.currentSpan);
          const services = yield* Effect.context<HttpClient.HttpClient>();

          return yield* Effect.mapError(
            procedure(input, {
              context: {
                services,
                deadline,
                ...(idempotencyKey === undefined ? undefined : { idempotencyKey }),
                ...(trace === undefined ? undefined : { trace }),
              },
            }),
            (error) => traced(hostedFailureOf(error), span.traceId),
          );
        });

        return yield* Effect.withSpan(ask, SENTRY_HOST_SPAN.ASK, {
          kind: "client",
          sampled,
          ...(parent === undefined ? undefined : { parent }),
        });
      });

    if (sent === undefined || sendParent(sent) === undefined) return yield* asked(undefined);

    return yield* Effect.acquireUseRelease(
      Effect.sync(() => startSpan(sent, SENTRY_HOST_SPAN.ASK)),
      (span) => asked(span?.trace ?? sent),
      (span, exit) => Effect.sync(() => span?.end(Exit.isFailure(exit))),
    );
  });
}

export interface LivePollInput {
  readonly [LIVE_POLL.QUERY]?: typeof LIVE_POLL.ON;
  readonly [LIVE_POLL.AFTER]?: string;
}
