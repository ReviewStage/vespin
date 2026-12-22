import { Schema as EffectSchema } from "effect";
import { savedVariablesSchema } from "./workspace-environment-wire.js";

export const agentVariablesSaveRequestSchema = EffectSchema.Struct({
  secret: EffectSchema.Boolean,
  variables: savedVariablesSchema,
});

export const secretNotRedactableDataSchema = EffectSchema.Struct({
  message: EffectSchema.optionalKey(EffectSchema.String),
});

export type AgentVariablesSaveRequest = typeof agentVariablesSaveRequestSchema.Type;
