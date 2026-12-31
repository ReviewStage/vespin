import { Schema } from "effect";

export const COMMAND_PREFIX = {
  MAX_TOKENS: 8,
  MAX_TOKEN_CHARS: 128,
} as const;

const PLAIN_TOKEN = /^[^\s\p{Cc};&|<>$`(){}\[\]*?"'\\#!]+$/u;

const CommandTokenSchema = Schema.String.check(
  Schema.isMaxLength(COMMAND_PREFIX.MAX_TOKEN_CHARS),
  Schema.isPattern(PLAIN_TOKEN),
);

export const CommandPrefixSchema = Schema.Array(CommandTokenSchema).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(COMMAND_PREFIX.MAX_TOKENS),
);

export type CommandPrefix = typeof CommandPrefixSchema.Type;
