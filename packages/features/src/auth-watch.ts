export const AUTH_EVENT = {
  RENEWAL: "renewal",
  RETRY: "retry",
  FORCED_SIGN_OUT: "forced_sign_out",
} as const;

export const AUTH_RENEWAL_OUTCOME = {
  OK: "ok",
  REFUSED: "refused",
  NETWORK: "network",
  FAILED: "failed",
} as const;

export type AuthRenewalOutcome = (typeof AUTH_RENEWAL_OUTCOME)[keyof typeof AUTH_RENEWAL_OUTCOME];

export const AUTH_RETRY_OUTCOME = {
  RECOVERED: "recovered",
  REFUSED: "refused",
  NETWORK: "network",
  NOT_RENEWED: "not_renewed",
  ACCOUNT_CHANGED: "account_changed",
} as const;

export type AuthRetryOutcome = (typeof AUTH_RETRY_OUTCOME)[keyof typeof AUTH_RETRY_OUTCOME];

export const FORCED_SIGN_OUT_REASON = {
  GRANT_REFUSED: "grant_refused",
  RENEWED_TOKEN_REFUSED: "renewed_token_refused",
  SESSION_ENDED: "session_ended",
} as const;

export type ForcedSignOutReason =
  (typeof FORCED_SIGN_OUT_REASON)[keyof typeof FORCED_SIGN_OUT_REASON];

export type AuthEvent =
  | {
      readonly kind: typeof AUTH_EVENT.RENEWAL;
      readonly outcome: AuthRenewalOutcome;
      readonly elapsedMs: number;
    }
  | { readonly kind: typeof AUTH_EVENT.RETRY; readonly outcome: AuthRetryOutcome }
  | { readonly kind: typeof AUTH_EVENT.FORCED_SIGN_OUT; readonly reason: ForcedSignOutReason };

export type WatchAuth = (event: AuthEvent) => void;

export interface AuthCrumb {
  readonly category: "auth";
  readonly level: "info" | "warning";
  readonly message: AuthEvent["kind"];
  readonly data: Readonly<Record<string, string | number>>;
}

export function authCrumb(event: AuthEvent): AuthCrumb {
  const category = "auth";
  const message = event.kind;

  switch (event.kind) {
    case AUTH_EVENT.RENEWAL:
      return {
        category,
        level: event.outcome === AUTH_RENEWAL_OUTCOME.OK ? "info" : "warning",
        message,
        data: { outcome: event.outcome, duration_ms: event.elapsedMs },
      };
    case AUTH_EVENT.RETRY:
      return {
        category,
        level: event.outcome === AUTH_RETRY_OUTCOME.RECOVERED ? "info" : "warning",
        message,
        data: { outcome: event.outcome },
      };
    case AUTH_EVENT.FORCED_SIGN_OUT:
      return { category, level: "warning", message, data: { reason: event.reason } };
  }
}
