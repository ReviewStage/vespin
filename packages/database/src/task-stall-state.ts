import { Schema } from "effect";

export const TaskStallStateSchema = Schema.Struct({
  nudgedAt: Schema.DateFromString,
  nudgedAgentId: Schema.NullOr(Schema.String),
  nudgeLineId: Schema.NullOr(Schema.String),
  nudges: Schema.Int,
  escalatedAt: Schema.NullOr(Schema.DateFromString),
});

export type TaskStallState = typeof TaskStallStateSchema.Encoded;
