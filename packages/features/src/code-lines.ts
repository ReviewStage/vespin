import { Schema } from "effect";

const codeTokenSchema = Schema.Struct({
  text: Schema.String,
  color: Schema.optionalKey(Schema.String),
  lightColor: Schema.optionalKey(Schema.String),
});

export type CodeToken = typeof codeTokenSchema.Type;

export const codeLinesSchema = Schema.Array(Schema.Array(codeTokenSchema));

export type CodeLines = typeof codeLinesSchema.Type;
