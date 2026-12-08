import { InstaboxAuthError, InstaboxError, InstaboxQuotaError } from "@insforge/instabox-sdk";
import { APIError } from "@vercel/sandbox";
import {
  answeredRefusal,
  errorWords,
  goneRefusal,
  type ProviderRefusal,
  REFUSAL,
  refused,
  statusRefusal,
} from "../refusal.js";

const VERCEL_CREDENTIAL_SAID =
  /^(?:Vercel authentication failed|Vercel team\/project configuration failed|Missing Vercel)/u;

const INSTABOX_CODE = { NO_ACCESS: "permission_denied", NOT_FOUND: "not_found" } as const;

const INSTABOX_WAITED_OUT: ReadonlySet<string> = new Set(["rate_limited", "concurrency_limit"]);

const INSTABOX_KEY_MISSING_SAID = /^Missing InstaBox API key/u;

export function vercelRefusal(cause: unknown): ProviderRefusal {
  if (cause instanceof APIError) return statusRefusal(cause.response.status, cause.message);

  if (VERCEL_CREDENTIAL_SAID.test(errorWords(cause))) return refused(REFUSAL.CREDENTIAL);

  return answeredRefusal(cause);
}

export function instaboxRefusal(cause: unknown): ProviderRefusal {
  if (cause instanceof InstaboxAuthError) {
    return refused(
      cause.code === INSTABOX_CODE.NO_ACCESS ? REFUSAL.UNAVAILABLE : REFUSAL.CREDENTIAL,
    );
  }

  if (cause instanceof InstaboxQuotaError) {
    return cause.retryable || INSTABOX_WAITED_OUT.has(cause.code)
      ? refused(REFUSAL.UNAVAILABLE, true)
      : { code: REFUSAL.PLAN_LIMIT, retryable: false, limit: cause.code };
  }

  if (cause instanceof InstaboxError) {
    return cause.code === INSTABOX_CODE.NOT_FOUND
      ? goneRefusal(cause.message)
      : refused(REFUSAL.UNAVAILABLE, cause.retryable);
  }

  if (INSTABOX_KEY_MISSING_SAID.test(errorWords(cause))) return refused(REFUSAL.CREDENTIAL);

  return answeredRefusal(cause);
}
