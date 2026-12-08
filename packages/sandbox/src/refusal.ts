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

export type RefusalClassifier = (cause: unknown) => ProviderRefusal;

const ANSWERED = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  NAME_TAKEN: 409,
  GONE: 410,
  ENDING: 422,
  TOO_MANY_REQUESTS: 429,
  SERVER_ERROR: 500,
} as const;

const STATUS_SAID = /\bstatus(?: code)? (\d{3})\b/iu;

const SNAPSHOT_SAID = /snapshot/iu;

const ENDING_SAID = /stopping|snapshotting/iu;

const AnsweredSchema = Schema.Struct({
  status: Schema.optional(Schema.Number),
  statusCode: Schema.optional(Schema.Number),
  response: Schema.optional(Schema.Struct({ status: Schema.optional(Schema.Number) })),
});

const answeredOf = Schema.decodeUnknownOption(AnsweredSchema);

export function refused(code: AnsweredCode, retryable = false): ProviderRefusal {
  return { code, retryable };
}

export function goneRefusal(said: string): ProviderRefusal {
  return refused(SNAPSHOT_SAID.test(said) ? REFUSAL.SNAPSHOT_GONE : REFUSAL.GONE);
}

export function errorWords(cause: unknown): string {
  return cause instanceof Error ? cause.message : "";
}

function answeredStatus(cause: unknown): number | undefined {
  const answered = Option.getOrUndefined(answeredOf(cause));
  const carried = answered?.status ?? answered?.statusCode ?? answered?.response?.status;

  if (carried !== undefined) return carried;
  const written = STATUS_SAID.exec(errorWords(cause))?.[1];

  return written === undefined ? undefined : Number(written);
}

export function statusRefusal(status: number | undefined, said: string): ProviderRefusal {
  if (status === ANSWERED.NOT_FOUND) return goneRefusal(said);

  if (status === ANSWERED.GONE && SNAPSHOT_SAID.test(said)) return refused(REFUSAL.SNAPSHOT_GONE);

  if (status === ANSWERED.NAME_TAKEN) return refused(REFUSAL.NAME_TAKEN);

  if (status === ANSWERED.ENDING && ENDING_SAID.test(said)) return refused(REFUSAL.ENDING);

  if (status === ANSWERED.UNAUTHORIZED || status === ANSWERED.FORBIDDEN) {
    return refused(REFUSAL.CREDENTIAL);
  }

  return refused(
    REFUSAL.UNAVAILABLE,
    status !== undefined &&
      (status === ANSWERED.TOO_MANY_REQUESTS || status >= ANSWERED.SERVER_ERROR),
  );
}

export function answeredRefusal(cause: unknown): ProviderRefusal {
  return statusRefusal(answeredStatus(cause), errorWords(cause));
}

export class ProviderRefused extends Error {
  readonly refusal: ProviderRefusal;

  constructor(refusal: ProviderRefusal, said: string) {
    super(said);
    this.name = "ProviderRefused";
    this.refusal = refusal;
  }
}

export function carriedRefusal(cause: unknown): ProviderRefusal {
  return cause instanceof ProviderRefused ? cause.refusal : answeredRefusal(cause);
}
