/**
 * glyph-wire.ts -- one Lucide glyph as the wire carries it, by its name: a section's icon and a Manager's face alike.
 *
 * A glyph travels as Lucide's kebab-case name, never as drawing, so any
 * name of that shape is taken, and a client that knows no such icon draws
 * none in its place.
 */

import { Schema as EffectSchema } from "effect";

/** The most characters a glyph's name may spell; Lucide's longest is about half of it. */
export const MAX_GLYPH_CHARS = 64;

/** A glyph's name, as Lucide spells it: lower-case words and numbers joined by hyphens, bounded. */
export const glyphSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(MAX_GLYPH_CHARS),
  EffectSchema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
);
