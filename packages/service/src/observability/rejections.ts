import * as Sentry from "@sentry/effect";
import { Effect, References } from "effect";

const REJECTION_METRIC = {
  RATE_LIMITED: "app.rate_limit.rejected",
  AUTH_FAILED: "app.auth.failures",
} as const;

export const RATE_LIMIT_SCOPE = {
  AUTH: "auth",
  DEVICE_LOGIN_POLL: "device_login_poll",
  DEVICE_PAIRING: "device_pairing",
  DISCORD: "discord",
  EVENTS: "events",
  FEEDBACK: "feedback",
  GIT_CREDENTIAL: "git_credential",
  GIT_PROXY: "git_proxy",
  GITHUB: "github",
  GITHUB_TOKEN_SAVE: "github_token_save",
  HOST_PAIRING: "host_pairing",
  LINK_PREVIEW: "link_preview",
  PROVIDER_KEY_SAVE: "provider_key_save",
  RUNNER_PICTURES: "runner_pictures",
  RUNNER_TOKEN: "runner_token",
  SLACK: "slack",
} as const;

export type RateLimitScope = (typeof RATE_LIMIT_SCOPE)[keyof typeof RATE_LIMIT_SCOPE];

export const AUTH_FAILURE = {
  INVALID_SESSION: "invalid_session",
  INVALID_TOKEN: "invalid_token",
  REFUSED: "refused",
  UNAVAILABLE: "unavailable",
} as const;

export type AuthFailureReason = (typeof AUTH_FAILURE)[keyof typeof AUTH_FAILURE];

function warned(words: string, labels: Readonly<Record<string, string>>): Effect.Effect<void> {
  return Effect.provideService(Effect.logWarning(words), References.CurrentLogAnnotations, labels);
}

export function rateLimitRejected(scope: RateLimitScope): Effect.Effect<void> {
  return Effect.andThen(
    Effect.sync(() =>
      Sentry.metrics.count(REJECTION_METRIC.RATE_LIMITED, 1, { attributes: { scope } }),
    ),
    warned("rate limit rejected", { scope }),
  );
}

export function authFailed(reason: AuthFailureReason): Effect.Effect<void> {
  return Effect.andThen(
    Effect.sync(() =>
      Sentry.metrics.count(REJECTION_METRIC.AUTH_FAILED, 1, { attributes: { reason } }),
    ),
    warned("authentication failed", { reason }),
  );
}
