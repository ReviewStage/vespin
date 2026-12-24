import { Schema as EffectSchema } from "effect";

export const countedNumber = EffectSchema.Finite.check(EffectSchema.isGreaterThanOrEqualTo(0));

export const LATEST_INSTANT = 8_640_000_000_000_000;
