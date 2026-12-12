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

const SNAPSHOT_NOT_FOUND = "snapshot_not_found";

const SNAPSHOT_SAID = /snapshot/iu;

const ENDING_SAID = /stopping|snapshotting/iu;

const QUOTA_SAID = /quota|credit|spend|subscription|payment|billing/iu;

const CAUSE_DEPTH = 3;

const EnvelopeSchema = Schema.Struct({
  error: Schema.Struct({
    code: Schema.optionalKey(Schema.NullOr(Schema.String)),
    type: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
});

const statusFieldOf = Schema.decodeUnknownOption(Schema.Struct({ status: Schema.Number }));

const statusCodeOf = Schema.decodeUnknownOption(Schema.Struct({ statusCode: Schema.Number }));

const responseOf = Schema.decodeUnknownOption(
  Schema.Struct({ response: Schema.Struct({ status: Schema.Number }) }),
);

const codeOf = Schema.decodeUnknownOption(Schema.Struct({ code: Schema.String }));

const retryableOf = Schema.decodeUnknownOption(Schema.Struct({ retryable: Schema.Boolean }));

const bodyOf = Schema.decodeUnknownOption(Schema.Struct({ body: Schema.Unknown }));

const jsonOf = Schema.decodeUnknownOption(Schema.Struct({ json: Schema.Unknown }));

const textOf = Schema.decodeUnknownOption(Schema.Struct({ text: Schema.String }));

const envelopeOf = Schema.decodeUnknownOption(EnvelopeSchema);

function carriedStatusOf(cause: unknown): number | undefined {
  const carried = [
    Option.map(statusFieldOf(cause), (each) => each.status),
    Option.map(statusCodeOf(cause), (each) => each.statusCode),
    Option.map(responseOf(cause), (each) => each.response.status),
  ].flatMap(Option.toArray);

  return carried.find((each) => each > 0);
}

export function refused(code: AnsweredCode, retryable = false): ProviderRefusal {
  return { code, retryable };
}

function errorWords(cause: unknown): string {
  const parts: string[] = [];
  let at: unknown = cause;
  let depth = 0;

  while (at !== undefined && at !== null && depth < CAUSE_DEPTH) {
    if (at instanceof Error && at.message !== "") parts.push(at.message);
    const text = Option.getOrUndefined(textOf(at))?.text;

    if (text !== undefined && text !== "") parts.push(text);
    at = at instanceof Error ? at.cause : undefined;
    depth += 1;
  }

  return parts.join(" ");
}

function statusOf(cause: unknown, words: string): number | undefined {
  const carried = carriedStatusOf(cause);

  if (carried !== undefined) return carried;
  const written = STATUS_SAID.exec(words)?.[1];

  return written === undefined ? undefined : Number(written);
}

function codesOf(cause: unknown): readonly string[] {
  const sent = Option.orElse(
    Option.map(bodyOf(cause), (each) => each.body),
    () => Option.map(jsonOf(cause), (each) => each.json),
  );

  const envelope = Option.getOrUndefined(Option.flatMap(sent, envelopeOf))?.error;
  const code = Option.getOrUndefined(codeOf(cause))?.code;

  return [envelope?.code, envelope?.type, code].filter(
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
  if (status === ANSWERED.GONE && SNAPSHOT_SAID.test(said)) {
    return refused(REFUSAL.SNAPSHOT_GONE);
  }

  if (GONE_STATUSES.has(status)) {
    return refused(REFUSAL.GONE);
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
  const codes = codesOf(cause);
  const words = errorWords(cause);
  const status = statusOf(cause, words);
  const retryable = Option.getOrUndefined(retryableOf(cause))?.retryable ?? false;
  const limited = planLimitOf(status, codes);

  if (limited !== undefined) return limited;

  if (codes.includes(SNAPSHOT_NOT_FOUND)) return refused(REFUSAL.SNAPSHOT_GONE);

  return status === undefined
    ? refused(REFUSAL.UNAVAILABLE, retryable)
    : statusRefusal(status, [words, ...codes].join(" "), retryable);
}
