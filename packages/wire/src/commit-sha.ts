import { Schema as EffectSchema } from "effect";

export const commitShaSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(40),
  EffectSchema.isMaxLength(40),
  EffectSchema.isPattern(/^[0-9a-f]{40}$/u),
);
