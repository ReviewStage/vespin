import { Schema as EffectSchema } from "effect";

export const productEventsAnswerSchema = EffectSchema.Struct({
  accepted: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
});
