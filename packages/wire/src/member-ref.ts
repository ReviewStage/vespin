import { Schema as EffectSchema } from "effect";

export const memberRefSchema = EffectSchema.Struct({
  userId: EffectSchema.String,
  name: EffectSchema.String,
});
