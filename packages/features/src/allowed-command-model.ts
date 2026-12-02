import { type CommandPrefix, CommandPrefixSchema } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Result } from "effect";

export const TYPED_COMMAND_REFUSAL = {
  EMPTY: "empty",
  NOT_A_PREFIX: "not-a-prefix",
} as const;

export type TypedCommandRefusal =
  (typeof TYPED_COMMAND_REFUSAL)[keyof typeof TYPED_COMMAND_REFUSAL];

const ANY_REST = "*";

export function typedCommandPrefix(
  typed: string,
): { readonly prefix: CommandPrefix } | { readonly refused: TypedCommandRefusal } {
  const words = typed.split(/\s+/u).filter((word) => word !== "");
  const named = words.at(-1) === ANY_REST ? words.slice(0, -1) : words;

  if (named.length === 0) return { refused: TYPED_COMMAND_REFUSAL.EMPTY };
  const prefix = Result.getOrUndefined(readEither(CommandPrefixSchema)(named));

  return prefix === undefined ? { refused: TYPED_COMMAND_REFUSAL.NOT_A_PREFIX } : { prefix };
}

export function allowedCommandWords(prefix: readonly string[]): string {
  return [...prefix, ANY_REST].join(" ");
}

export function samePrefix(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((word, at) => word === other[at]);
}
