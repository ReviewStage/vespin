import * as Sentry from "@sentry/effect";
import { Cause, Clock, Duration, Effect, Exit, Option } from "effect";
import { HttpServerRequest } from "effect/http";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { HOSTED_REFUSAL, HOSTED_REFUSAL_STATUS, type HostedRefusal } from "../http/http-effect.js";

const WEBHOOK_METRIC = {
  RECEIVED: "app.webhook.received",
  DURATION_MILLIS: "app.webhook.duration_ms",
} as const;

export const WEBHOOK_PROVIDER = {
  AUTOMATION: "automation",
  GITHUB: "github",
  LINEAR: "linear",
  SENTRY: "sentry",
  SLACK: "slack",
} as const;

export type WebhookProvider = (typeof WEBHOOK_PROVIDER)[keyof typeof WEBHOOK_PROVIDER];

const WEBHOOK_OUTCOME = {
  OK: "ok",
  DUPLICATE: "duplicate",
  INVALID_SIGNATURE: "invalid_signature",
  BAD_REQUEST: "bad_request",
  ERROR: "error",
} as const;

type WebhookOutcome = (typeof WEBHOOK_OUTCOME)[keyof typeof WEBHOOK_OUTCOME];

function failedOutcome(cause: Cause.Cause<HostedRefusal>): WebhookOutcome {
  const refusal = Cause.findErrorOption(cause);

  if (Option.isNone(refusal)) return WEBHOOK_OUTCOME.ERROR;
  const { error } = refusal.value;

  if (error === HOSTED_REFUSAL.INVALID_TOKEN.error) return WEBHOOK_OUTCOME.INVALID_SIGNATURE;

  return HOSTED_REFUSAL_STATUS[error] < HOSTED_HTTP_STATUS.INTERNAL_ERROR
    ? WEBHOOK_OUTCOME.BAD_REQUEST
    : WEBHOOK_OUTCOME.ERROR;
}

export const webhookMeasured =
  (provider: WebhookProvider, retryHeader?: string) =>
  <A, R>(
    endpoint: Effect.Effect<A, HostedRefusal, R>,
  ): Effect.Effect<A, HostedRefusal, R | HttpServerRequest.HttpServerRequest> =>
    Effect.gen(function* () {
      const { headers } = yield* HttpServerRequest.HttpServerRequest;
      const sentAgain = retryHeader !== undefined && headers[retryHeader] !== undefined;
      const since = yield* Clock.monotonicTimeNanos;

      return yield* Effect.onExit(endpoint, (exit) =>
        Effect.map(Clock.monotonicTimeNanos, (now) => {
          const answered = sentAgain ? WEBHOOK_OUTCOME.DUPLICATE : WEBHOOK_OUTCOME.OK;
          const outcome = Exit.isSuccess(exit) ? answered : failedOutcome(exit.cause);
          Sentry.metrics.count(WEBHOOK_METRIC.RECEIVED, 1, { attributes: { provider, outcome } });
          Sentry.metrics.distribution(
            WEBHOOK_METRIC.DURATION_MILLIS,
            Duration.toMillis(Duration.nanos(now - since)),
            { unit: "millisecond", attributes: { provider } },
          );
        }),
      );
    });
