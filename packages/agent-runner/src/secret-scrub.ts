import { isRecord, isWireArray, isWireString, type WireValue } from "@repo/wire";

const SECRET_REDACTED = "[redacted]";

const NAMED_SECRET_MIN_LENGTH = 8;
const PROTOCOL_WORD = /^[A-Za-z_]+$/u;

const CREDENTIAL_PATTERNS: readonly RegExp[] = [
  /sk-ant-[\w-]{80,}/gu,
  /sk-(?:(?:proj|svcacct|admin)-)?[\w-]{20,100}T3BlbkFJ[\w-]{20,}/gu,
  /gh[pousr]_[A-Za-z0-9]{36,}/gu,
  /ghs_[A-Za-z0-9]+_eyJ[\w.-]{20,}/gu,
  /github_pat_\w{82,}/gu,
  /(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Za-z0-9])/gu,
  /xox[abprs]-\d[A-Za-z0-9-]{20,}/gu,
  /xapp-\d-[A-Za-z0-9]+-\d+-[A-Za-z0-9]{32,}/gu,
  /[sr]k_live_[A-Za-z0-9]{24,}/gu,
  /AIza[\w-]{35}(?![\w-])/gu,
  /-----BEGIN (?:[A-Z0-9]+ ){0,3}PRIVATE KEY(?: BLOCK)?-----(?:(?!-----BEGIN )[\s\S]){64,16384}?-----END (?:[A-Z0-9]+ ){0,3}PRIVATE KEY(?: BLOCK)?-----/gu,
];

export function scrubsAsNamedSecret(value: string): boolean {
  return (
    value.length >= NAMED_SECRET_MIN_LENGTH &&
    !PROTOCOL_WORD.test(value) &&
    !value.includes("\u0000") &&
    !SECRET_REDACTED.includes(value)
  );
}

export function longestFirst(values: readonly string[]): readonly string[] {
  return values.filter((value) => value !== "").sort((one, other) => other.length - one.length);
}

export function redactedText(text: string, secrets: readonly string[]): string {
  const named = secrets.reduce(
    (scrubbing, secret) => scrubbing.replaceAll(secret, SECRET_REDACTED),
    text,
  );

  return CREDENTIAL_PATTERNS.reduce(
    (scrubbing, pattern) => scrubbing.replace(pattern, SECRET_REDACTED),
    named,
  );
}

export function redactedJson(value: WireValue, secrets: readonly string[]): WireValue {
  if (isWireString(value)) return redactedText(value, secrets);

  if (isWireArray(value)) return value.map((each) => redactedJson(each, secrets));

  if (!isRecord(value)) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, each]) => [
      redactedText(key, secrets),
      redactedJson(each, secrets),
    ]),
  );
}
