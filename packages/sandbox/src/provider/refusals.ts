import { InstaboxAuthError, InstaboxError, InstaboxQuotaError } from "@insforge/instabox-sdk";
import {
  ApiError,
  InvalidArgumentError,
  NotFoundError,
  PermissionDeniedError,
  SailboxCreationError,
  SailboxTerminatedError,
  SailError,
} from "@sailresearch/sdk";
import { APIError } from "@vercel/sandbox";
import { Option, Schema } from "effect";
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

const SAIL_KEY_SAID = /api[ _-]?key/iu;

const SAIL_KEY_MISSING_SAID = /^Missing Sail API key/u;

const SAIL_PLAN_LIMIT = {
  QUOTA_EXCEEDED: "quota_exceeded_error",
  CREDITS_EXHAUSTED: "credits_exhausted",
  BILLING: "billing_error",
} as const;

const SAIL_PLAN_LIMIT_CODES: ReadonlySet<string> = new Set(Object.values(SAIL_PLAN_LIMIT));

const SAIL_CHECKPOINT_SAID = /checkpoint/iu;

const INSTABOX_CODE = { NO_ACCESS: "permission_denied", NOT_FOUND: "not_found" } as const;

const INSTABOX_WAITED_OUT_CODE = {
  RATE_LIMITED: "rate_limited",
  CONCURRENCY_LIMIT: "concurrency_limit",
} as const;

const INSTABOX_WAITED_OUT: ReadonlySet<string> = new Set(Object.values(INSTABOX_WAITED_OUT_CODE));

const INSTABOX_KEY_MISSING_SAID = /^Missing InstaBox API key/u;

const SailBodySchema = Schema.Struct({
  error: Schema.Struct({
    type: Schema.optionalKey(Schema.String),
    code: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
});

const sailBodyOf = Schema.decodeUnknownOption(SailBodySchema);

function sailPlanLimit(body: typeof SailBodySchema.Type | undefined): string | undefined {
  const said = body?.error;

  return [said?.code, said?.type].find(
    (each): each is string =>
      each !== undefined && each !== null && SAIL_PLAN_LIMIT_CODES.has(each),
  );
}

export function vercelRefusal(cause: unknown): ProviderRefusal {
  if (cause instanceof APIError) return statusRefusal(cause.response.status, cause.message);

  if (VERCEL_CREDENTIAL_SAID.test(errorWords(cause))) return refused(REFUSAL.CREDENTIAL);

  return answeredRefusal(cause);
}

export function sailRefusal(cause: unknown): ProviderRefusal {
  if (
    (cause instanceof InvalidArgumentError || cause instanceof PermissionDeniedError) &&
    SAIL_KEY_SAID.test(cause.message)
  ) {
    return refused(REFUSAL.CREDENTIAL);
  }

  if (cause instanceof NotFoundError || cause instanceof SailboxTerminatedError) {
    return SAIL_CHECKPOINT_SAID.test(cause.message)
      ? refused(REFUSAL.SNAPSHOT_GONE)
      : goneRefusal(cause.message);
  }

  if (cause instanceof ApiError || cause instanceof SailboxCreationError) {
    const limit = sailPlanLimit(Option.getOrUndefined(sailBodyOf(cause.body)));

    if (limit !== undefined) return { code: REFUSAL.PLAN_LIMIT, retryable: false, limit };

    return cause.status === undefined
      ? refused(REFUSAL.UNAVAILABLE, cause.retryable)
      : statusRefusal(cause.status, cause.message);
  }

  if (cause instanceof SailError) return refused(REFUSAL.UNAVAILABLE, cause.retryable);

  if (SAIL_KEY_MISSING_SAID.test(errorWords(cause))) return refused(REFUSAL.CREDENTIAL);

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
