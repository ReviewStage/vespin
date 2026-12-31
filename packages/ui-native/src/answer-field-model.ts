import type { InboxFieldValue } from "@repo/features/inbox-wire";
import { Predicate } from "effect";

export const ANSWER_FIELD = {
  TEXT: "text",
  NUMBER: "number",
  SELECT: "select",
  BOOLEAN: "boolean",
} as const;

export type AnswerFieldKind = (typeof ANSWER_FIELD)[keyof typeof ANSWER_FIELD];

export function typedValue(
  kind: AnswerFieldKind,
  typed: string | boolean,
): InboxFieldValue | undefined {
  if (Predicate.isBoolean(typed)) return typed;

  if (typed.trim() === "") return undefined;

  if (kind !== ANSWER_FIELD.NUMBER) return typed;
  const number = Number(typed.trim().replace(",", "."));

  return Number.isFinite(number) ? number : typed;
}

export function drawnValue(value: InboxFieldValue | undefined): string | boolean {
  if (Predicate.isBoolean(value)) return value;

  return value === undefined ? "" : String(value);
}

export function fieldWords(kind: AnswerFieldKind, typed: string, drafted: string): string {
  return drawnValue(typedValue(kind, typed)) === drafted ? typed : drafted;
}
