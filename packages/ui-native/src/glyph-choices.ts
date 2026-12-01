// glyph-choices.ts -- every Lucide glyph a picker offers, as the asset catalog holds them, the suggested first, read once, the first time a picker asks, and shared by every picker after.

import { type GlyphChoice, glyphChoices } from "@repo/features/section-icon-model";
import { EVERY_LUCIDE_SYMBOL } from "./tokens/every-lucide-symbol.js";

/** Every glyph, once read. */
let everyGlyph: readonly GlyphChoice[] | undefined;

/** Every Lucide glyph a picker offers, as the panel's Icons tab lists them. Note that they are sorted and worded once for the app's life, since some 1,850 of them would otherwise be sorted again each time a picker opens. */
export function readGlyphs(): readonly GlyphChoice[] {
  everyGlyph ??= glyphChoices(EVERY_LUCIDE_SYMBOL);

  return everyGlyph;
}
