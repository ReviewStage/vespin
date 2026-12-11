import { Option, Schema } from "effect";
import type { SandboxCapability } from "./vocabulary.js";

export const REFUSAL = {
  GONE: "gone",
  SNAPSHOT_GONE: "snapshot-gone",
  NAME_TAKEN: "name-taken",
  ENDING: "ending",
  CREDENTIAL: "credential",
  PLAN_LIMIT: "plan-limit",
  UNAVAILABLE: "unavailable",
  UNSUPPORTED: "unsupported",
} as const;

type RefusalCode = (typeof REFUSAL)[keyof typeof REFUSAL];

type AnsweredCode = Exclude<RefusalCode, typeof REFUSAL.UNSUPPORTED>;

export type ProviderRefusal =
  | { readonly code: AnsweredCode; readonly retryable: boolean; readonly limit?: string }
  | {
      readonly code: typeof REFUSAL.UNSUPPORTED;
      readonly retryable: false;
      readonly capability: SandboxCapability;
    };

const ANSWERED = {
  UNAUTHORIZED: 401,
  PAYMENT_REQUIRED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  NAME_TAKEN: 409,
  GONE: 410,
  UNPROCESSABLE: 422,
  TOO_MANY_REQUESTS: 429,
  SERVER_ERROR: 500,
} as const;

const GONE_STATUSES: ReadonlySet<number> = new Set([ANSWERED.NOT_FOUND, ANSWERED.GONE]);

const ENDING_STATUSES: ReadonlySet<number> = new Set([ANSWERED.NAME_TAKEN, ANSWERED.UNPROCESSABLE]);

const CREDENTIAL_STATUSES: ReadonlySet<number> = new Set([
  ANSWERED.UNAUTHORIZED,
  ANSWERED.FORBIDDEN,
]);

const STATUS_SAID = /\bstatus(?: code)? (\d{3})\b/iu;

const SNAPSHOT_SAID = /snapshot/iu;

const ENDING_SAID = /stopping|snapshotting/iu;

const QUOTA_SAID = /quota|credit|spend|subscription|payment|billing/iu;

const EnvelopeSchema = Schema.Struct({
  error: Schema.Struct({
    code: Schema.optionalKey(Schema.NullOr(Schema.String)),
    type: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
});

const AnsweredSchema = Schema.Struct({
  status: Schema.optional(Schema.Number),
  statusCode: Schema.optional(Schema.Number),
  response: Schema.optional(Schema.Struct({ status: Schema.optional(Schema.Number) })),
  retryable: Schema.optional(Schema.Boolean),
  code: Schema.optional(Schema.String),
  body: Schema.optional(Schema.Unknown),
  json: Schema.optional(Schema.Unknown),
});

const answeredOf = Schema.decodeUnknownOption(AnsweredSchema);

const envelopeOf = Schema.decodeUnknownOption(EnvelopeSchema);

type Answered = typeof AnsweredSchema.Type;

export function refused(code: AnsweredCode, retryable = false): ProviderRefusal {
  return { code, retryable };
}

export function errorWords(cause: unknown): string {
  return cause instanceof Error ? cause.message : "";
}

function statusOf(answered: Answered | undefined, words: string): number | undefined {
  const carried = answered?.status ?? answered?.statusCode ?? answered?.response?.status;

  if (carried !== undefined && carried > 0) return carried;
  const written = STATUS_SAID.exec(words)?.[1];

  return written === undefined ? undefined : Number(written);
}

function codesOf(answered: Answered | undefined): readonly string[] {
  const envelope = Option.getOrUndefined(envelopeOf(answered?.body ?? answered?.json))?.error;

  return [envelope?.code, envelope?.type, answered?.code].filter(
    (each): each is string => each !== undefined && each !== null && each !== "",
  );
}

function planLimitOf(
  status: number | undefined,
  codes: readonly string[],
): ProviderRefusal | undefined {
  const named = codes.find((each) => QUOTA_SAID.test(each));

  if (status !== ANSWERED.PAYMENT_REQUIRED && named === undefined) return undefined;
  const limit = named ?? codes[0];

  return limit === undefined
    ? { code: REFUSAL.PLAN_LIMIT, retryable: false }
    : { code: REFUSAL.PLAN_LIMIT, retryable: false, limit };
}

function statusRefusal(status: number, said: string, retryable: boolean): ProviderRefusal {
  if (GONE_STATUSES.has(status)) {
    return refused(SNAPSHOT_SAID.test(said) ? REFUSAL.SNAPSHOT_GONE : REFUSAL.GONE);
  }

  if (ENDING_STATUSES.has(status) && ENDING_SAID.test(said)) return refused(REFUSAL.ENDING);

  if (status === ANSWERED.NAME_TAKEN) return refused(REFUSAL.NAME_TAKEN);

  if (CREDENTIAL_STATUSES.has(status)) return refused(REFUSAL.CREDENTIAL);

  if (status === ANSWERED.TOO_MANY_REQUESTS || status >= ANSWERED.SERVER_ERROR) {
    return refused(REFUSAL.UNAVAILABLE, true);
  }

  return refused(REFUSAL.UNAVAILABLE, retryable);
}

export function sandboxRefusal(cause: unknown): ProviderRefusal {
  const answered = Option.getOrUndefined(answeredOf(cause));
  const codes = codesOf(answered);
  const words = errorWords(cause);
  const status = statusOf(answered, words);
  const retryable = answered?.retryable ?? false;
  const limited = planLimitOf(status, codes);

  if (limited !== undefined) return limited;

  return status === undefined
    ? refused(REFUSAL.UNAVAILABLE, retryable)
    : statusRefusal(status, [words, ...codes].join(" "), retryable);
}
