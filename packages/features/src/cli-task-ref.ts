import { Schema } from "effect";
import { isWireUuid } from "./service-wire.js";

const MAX_TASK_REF_CHARS = 64;

export const taskRefSchema = Schema.String.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(MAX_TASK_REF_CHARS),
);

const TASK_NUMBER = /^(?:([\p{L}\p{N}]+)-)?(\d+)$/u;

export type CliTaskRef =
  | { readonly id: string }
  | { readonly number: number; readonly prefix: string | undefined };

export function cliTaskRefOf(argument: string): CliTaskRef | undefined {
  const trimmed = argument.trim();
  const lowered = trimmed.toLowerCase();

  if (isWireUuid(lowered)) return { id: lowered };
  const parts = TASK_NUMBER.exec(trimmed);
  const number = Number(parts?.[2]);

  return Number.isSafeInteger(number) && number >= 1 ? { number, prefix: parts?.[1] } : undefined;
}
