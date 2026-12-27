import { Schema as EffectSchema } from "effect";
import { CommandPrefixSchema } from "../command-prefix.js";
import { countedNumber } from "../counted-number.js";
import { wireUuidSchema } from "../wire-uuid.js";

export const ALLOWED_COMMAND_QUERY = {
  ID: "id",
} as const;

export const allowedCommandIdSchema = wireUuidSchema;

const allowedCommandSchema = EffectSchema.Struct({
  id: allowedCommandIdSchema,
  prefix: EffectSchema.Array(EffectSchema.String),
  agentId: EffectSchema.NullOr(wireUuidSchema),
  addedAt: countedNumber,
});

export type AllowedCommand = typeof allowedCommandSchema.Type;

export const allowedCommandsAnswerSchema = EffectSchema.Struct({
  commands: EffectSchema.Array(allowedCommandSchema),
});

export type AllowedCommandsAnswer = typeof allowedCommandsAnswerSchema.Type;

export const allowedCommandAddRequestSchema = EffectSchema.Struct({
  prefix: CommandPrefixSchema,
});

export const allowedCommandEditRequestSchema = EffectSchema.Struct({
  id: allowedCommandIdSchema,
  prefix: CommandPrefixSchema,
});
