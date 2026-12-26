import { Schema as EffectSchema } from "effect";
import { savedVariablesSchema } from "../workspace-environment/workspace-environment-wire.js";

export const agentVariablesSaveRequestSchema = EffectSchema.Struct({
  secret: EffectSchema.Boolean,
  variables: savedVariablesSchema,
});

export type AgentVariablesSaveRequest = typeof agentVariablesSaveRequestSchema.Type;
