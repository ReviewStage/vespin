import { Schema as EffectSchema } from "effect";

export const countedNumber = EffectSchema.Finite.check(EffectSchema.isGreaterThanOrEqualTo(0));
