import { Schema } from "effect";

export const taskFollowerSchema = Schema.Struct({
  userId: Schema.String,
  assignee: Schema.Boolean,
  machines: Schema.Boolean,
});

export type TaskFollowerWire = typeof taskFollowerSchema.Type;
