import { type GlyphChoice, glyphChoices } from "@repo/features/section-icon-model";
import { EVERY_LUCIDE_SYMBOL } from "./tokens/every-lucide-symbol.js";

let everyGlyph: readonly GlyphChoice[] | undefined;

export function readGlyphs(): readonly GlyphChoice[] {
  everyGlyph ??= glyphChoices(EVERY_LUCIDE_SYMBOL);

  return everyGlyph;
}
