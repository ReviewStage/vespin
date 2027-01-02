import * as Sentry from "@sentry/effect";
import { Effect } from "effect";
import { HOSTED_HTTP_STATUS } from "./http.js";

const EARLY_REFUSALS_METRIC = "app.http.early_refusals";

const UNKNOWN_PATH = "other";

export const EARLY_REFUSAL = {
  UPGRADE_REQUIRED: { status: HOSTED_HTTP_STATUS.UPGRADE_REQUIRED, reason: "upgrade_required" },
  QUEUED_WRITE: { status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, reason: "queued_write" },
  METHOD_NOT_ALLOWED: {
    status: HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
    reason: "method_not_allowed",
  },
  NOT_FOUND: { status: HOSTED_HTTP_STATUS.NOT_FOUND, reason: "not_found" },
  BODY_TOO_LARGE: { status: HOSTED_HTTP_STATUS.PAYLOAD_TOO_LARGE, reason: "body_too_large" },
  UNDECODABLE_BODY: { status: HOSTED_HTTP_STATUS.BAD_REQUEST, reason: "undecodable_body" },
  CROSS_SITE_COOKIE: { status: HOSTED_HTTP_STATUS.FORBIDDEN, reason: "cross_site_cookie" },
} as const;

export type EarlyRefusal = (typeof EARLY_REFUSAL)[keyof typeof EARLY_REFUSAL];

export const refusedEarly = (
  { status, reason }: EarlyRefusal,
  declaredPath: string = UNKNOWN_PATH,
): Effect.Effect<void> =>
  Effect.suspend(() => {
    Sentry.metrics.count(EARLY_REFUSALS_METRIC, 1, { attributes: { status, reason } });

    return Effect.annotateLogs(Effect.logWarning("a request was refused early"), {
      status,
      reason,
      path: declaredPath,
    });
  });
