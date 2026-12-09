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

const VERCEL_ANSWERED = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  TOO_MANY_REQUESTS: 429,
  SERVER_ERROR: 500,
} as const;

const VERCEL_CODE = {
  SNAPSHOT_NOT_FOUND: "snapshot_not_found",
  STOPPING: "sandbox_stopping",
  SNAPSHOTTING: "sandbox_snapshotting",
} as const;

const VERCEL_ENDING_CODES: ReadonlySet<string> = new Set([
  VERCEL_CODE.STOPPING,
  VERCEL_CODE.SNAPSHOTTING,
]);

const VercelBodySchema = Schema.Struct({
  error: Schema.Struct({ code: Schema.optionalKey(Schema.String) }),
});

const vercelBodyOf = Schema.decodeUnknownOption(VercelBodySchema);

const VERCEL_OIDC_CONTEXT_MISSING: ReadonlySet<string> = new Set([
  "VercelOidcContextError",
  "LocalOidcContextError",
]);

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

function vercelAnswered(status: number, code: string | undefined): ProviderRefusal {
  if (code === VERCEL_CODE.SNAPSHOT_NOT_FOUND) return refused(REFUSAL.SNAPSHOT_GONE);

  if (code !== undefined && VERCEL_ENDING_CODES.has(code)) return refused(REFUSAL.ENDING);

  if (status === VERCEL_ANSWERED.NOT_FOUND) return refused(REFUSAL.GONE);

  if (status === VERCEL_ANSWERED.CONFLICT) return refused(REFUSAL.NAME_TAKEN);

  if (status === VERCEL_ANSWERED.UNAUTHORIZED || status === VERCEL_ANSWERED.FORBIDDEN) {
    return refused(REFUSAL.CREDENTIAL);
  }

  return refused(
    REFUSAL.UNAVAILABLE,
    status === VERCEL_ANSWERED.TOO_MANY_REQUESTS || status >= VERCEL_ANSWERED.SERVER_ERROR,
  );
}

function vercelOidcContextMissing(cause: unknown): boolean {
  if (!(cause instanceof Error)) return false;

  return VERCEL_OIDC_CONTEXT_MISSING.has(cause.name) || vercelOidcContextMissing(cause.cause);
}

export function vercelRefusal(cause: unknown): ProviderRefusal {
  if (vercelOidcContextMissing(cause)) return refused(REFUSAL.CREDENTIAL);

  if (!(cause instanceof APIError)) return refused(REFUSAL.UNAVAILABLE);

  return vercelAnswered(
    cause.response.status,
    Option.getOrUndefined(vercelBodyOf(cause.json))?.error.code,
  );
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
