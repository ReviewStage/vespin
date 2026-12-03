import { HTTP_METHOD, text } from "@repo/wire";
import { Effect, type Layer } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import { accountCall, callAnswered, NO_CREDENTIAL } from "../account-call.js";
import { LINK_ORIGIN } from "../link-home.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import type { FeedbackResult, FeedbackSubmission } from "./submission.js";

const FEEDBACK_ENVIRONMENT = {
  ORIGIN: "APP_FEEDBACK_ORIGIN",
} as const;

const FEEDBACK_DEFAULTS = {
  ORIGIN: LINK_ORIGIN,
  REQUEST_TIMEOUT_MS: 30_000,
} as const;

export const FEEDBACK_MEMBER_HEADER = {
  ID: "vespin-feedback-member",
  SIGNATURE: "vespin-feedback-member-signature",
} as const;

export const FEEDBACK_MEMBER_SIGNATURE_PURPOSE = "agent-feedback-member-v1";

const FEEDBACK_REFUSAL = {
  UNREACHABLE: "Could not reach the feedback service. Check the connection and try again.",
  REFUSED: "The feedback service did not take that. Try again.",
} as const;

interface FeedbackDeliveryOptions {
  baseUrl?: string;
  requestTimeoutMs?: number;
}

function report(message: string): void {
  console.error(message);
}

interface FeedbackDeliveryEffects {
  deliver(
    submission: FeedbackSubmission,
    headers?: Record<string, string>,
  ): Effect.Effect<FeedbackResult, never, HttpClient.HttpClient>;
}

export function feedbackDelivery(options: FeedbackDeliveryOptions = {}): FeedbackDeliveryEffects {
  const call = accountCall({
    baseUrl: text(options.baseUrl) ?? FEEDBACK_DEFAULTS.ORIGIN,
    credential: NO_CREDENTIAL,
    requestTimeoutMs: options.requestTimeoutMs ?? FEEDBACK_DEFAULTS.REQUEST_TIMEOUT_MS,
  });

  return {
    deliver: (submission, headers) =>
      Effect.map(
        call.send({
          method: HTTP_METHOD.POST,
          path: HOSTED_SERVICE_PATH.FEEDBACK,
          body: JSON.stringify(submission),
          headers,
        }),
        (answer): FeedbackResult => {
          if (!callAnswered(answer)) {
            report(`Feedback delivery did not complete: ${answer.errorName ?? "unknown error"}`);

            return { delivered: false, reason: FEEDBACK_REFUSAL.UNREACHABLE };
          }

          if (answer.response.ok) return { delivered: true };
          report(`Feedback delivery failed with status ${answer.response.status}`);

          return { delivered: false, reason: FEEDBACK_REFUSAL.REFUSED };
        },
      ),
  };
}

export interface FeedbackDeliveryFetchOptions extends FeedbackDeliveryOptions {
  httpClient?: Layer.Layer<HttpClient.HttpClient>;
}

export interface AmbientFeedbackDelivery {
  deliver(submission: FeedbackSubmission): Effect.Effect<FeedbackResult>;
}

export function feedbackDeliveryFromEnvironment(
  options: FeedbackDeliveryFetchOptions = {},
): AmbientFeedbackDelivery {
  const baseUrl = text(options.baseUrl) ?? text(process.env[FEEDBACK_ENVIRONMENT.ORIGIN]);

  const delivery = feedbackDelivery({
    ...(baseUrl === undefined ? undefined : { baseUrl }),
    ...(options.requestTimeoutMs === undefined
      ? undefined
      : { requestTimeoutMs: options.requestTimeoutMs }),
  });

  const client = options.httpClient ?? FetchHttpClient.layer;

  return {
    deliver: (submission) => Effect.provide(delivery.deliver(submission), client),
  };
}
