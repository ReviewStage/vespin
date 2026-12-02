import { Schema } from "effect";

export const AGENT_MOVED_PART = "data-agent-moved";

const MovedPlaceSchema = Schema.Struct({
  deviceId: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
});

export type MovedPlace = typeof MovedPlaceSchema.Type;

export const AgentMovedMarkSchema = Schema.Struct({
  at: Schema.Number,
  from: MovedPlaceSchema,
  to: MovedPlaceSchema,
});

export type AgentMovedMark = typeof AgentMovedMarkSchema.Type;
