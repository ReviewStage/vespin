import { Schema as EffectSchema } from "effect";

export const MAX_GLYPH_CHARS = 64;

export const glyphSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(MAX_GLYPH_CHARS),
  EffectSchema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
);
