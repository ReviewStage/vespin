import { Predicate } from "effect";

const VALUE_KIND = {
  STRING: "string",
  NUMBER: "number",
  BOOLEAN: "boolean",
  BIGINT: "bigint",
  SYMBOL: "symbol",
  UNDEFINED: "undefined",
  FUNCTION: "function",
  OBJECT: "object",
} as const;

type ValueKind = (typeof VALUE_KIND)[keyof typeof VALUE_KIND];

export function valueKind(cause: unknown): ValueKind {
  if (Predicate.isString(cause)) return VALUE_KIND.STRING;

  if (Predicate.isNumber(cause)) return VALUE_KIND.NUMBER;

  if (Predicate.isBoolean(cause)) return VALUE_KIND.BOOLEAN;

  if (Predicate.isBigInt(cause)) return VALUE_KIND.BIGINT;

  if (Predicate.isSymbol(cause)) return VALUE_KIND.SYMBOL;

  if (Predicate.isUndefined(cause)) return VALUE_KIND.UNDEFINED;

  if (Predicate.isFunction(cause)) return VALUE_KIND.FUNCTION;

  return VALUE_KIND.OBJECT;
}
