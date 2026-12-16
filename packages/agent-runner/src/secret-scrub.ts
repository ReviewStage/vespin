import { isRecord, isWireArray, isWireString, type WireValue } from "@repo/wire";

const SECRET_REDACTED = "[redacted]";

const NAMED_SECRET_MIN_LENGTH = 16;
const DIGITLESS_SECRET_MIN_LENGTH = 24;
const DIGIT = /\d/u;
const PROTOCOL_WORD = /^[A-Za-z_]+$/u;

export function longEnoughToScrub(value: string): boolean {
  return (
    value.length >= DIGITLESS_SECRET_MIN_LENGTH ||
    (value.length >= NAMED_SECRET_MIN_LENGTH && DIGIT.test(value))
  );
}

export function scrubsAsNamedSecret(value: string): boolean {
  return (
    longEnoughToScrub(value) &&
    !PROTOCOL_WORD.test(value) &&
    !value.includes("\u0000") &&
    !SECRET_REDACTED.includes(value)
  );
}

export function longestFirst(values: readonly string[]): readonly string[] {
  return values.filter((value) => value !== "").sort((one, other) => other.length - one.length);
}

export function redactedText(text: string, secrets: readonly string[]): string {
  return secrets.reduce((scrubbing, secret) => scrubbing.replaceAll(secret, SECRET_REDACTED), text);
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
