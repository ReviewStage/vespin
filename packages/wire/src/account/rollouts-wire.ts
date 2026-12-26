import { Schema } from "effect";

export const rolloutsAnswerSchema = Schema.Struct({
  rollouts: Schema.optionalKey(Schema.Record(Schema.String, Schema.Boolean)),
});
