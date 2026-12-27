import { Schema as EffectSchema } from "effect";

export const presenceDoneAnswerSchema = EffectSchema.Struct({
  done: EffectSchema.Literal(true),
});

export type PresenceDoneAnswer = typeof presenceDoneAnswerSchema.Type;
