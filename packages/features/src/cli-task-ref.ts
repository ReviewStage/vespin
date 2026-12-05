import { Schema } from "effect";
import { isWireUuid } from "./service-wire.js";
import { typedTaskKeyOf } from "./workspace-key.js";

const MAX_TASK_REF_CHARS = 64;

export const taskRefSchema = Schema.String.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(MAX_TASK_REF_CHARS),
);

export type CliTaskRef =
  | { readonly id: string }
  | { readonly number: number; readonly prefix: string | undefined };

export function cliTaskRefOf(argument: string): CliTaskRef | undefined {
  const trimmed = argument.trim();
  const lowered = trimmed.toLowerCase();

  if (isWireUuid(lowered)) return { id: lowered };
  const key = typedTaskKeyOf(trimmed);

  return key === undefined ? undefined : { number: key.number, prefix: key.prefix };
}
