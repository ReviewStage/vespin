import { Schema } from "effect";

export const AgentWakeupStateSchema = Schema.Struct({
  id: Schema.String,
  prompt: Schema.String,
  createdAt: Schema.DateFromString,
});

export type AgentWakeupState = typeof AgentWakeupStateSchema.Encoded;
