import { Schema } from "effect";

export const writeViaSchema = Schema.Struct({
  clientId: Schema.String,
  name: Schema.optionalKey(Schema.String),
});

export type WriteVia = typeof writeViaSchema.Type;
