import { Schema as EffectSchema } from "effect";

export const supportAccessAnswerSchema = EffectSchema.Struct({
  supportAccessUntil: EffectSchema.NullOr(EffectSchema.Number),
});

export type SupportAccessAnswerWire = typeof supportAccessAnswerSchema.Type;
