import { GLYPH, type Glyph, inCatalog } from "./glyph.js";

const CATALOG_BOX_PER_FONT_SIZE = 1.17;

const CATALOG_WIDTH_PER_FONT_SIZE = 1.05;

const BOX_PER_FONT_SIZE: ReadonlyMap<Glyph, number> = new Map([
  [GLYPH.ADD, 1.06],
  [GLYPH.CHECK, CATALOG_WIDTH_PER_FONT_SIZE],
  [GLYPH.COPY, 1.41],
  [GLYPH.LINK, 1.26],
  [GLYPH.SEARCH, 1.18],
  [GLYPH.SETTINGS, 1.3],
  [GLYPH.SHARE, 1.35],
  [GLYPH.ROUND_BOX, 1.17],
  [GLYPH.ROUND_BOX_MIXED, 1.17],
  [GLYPH.ROUND_BOX_TICKED, 1.17],
]);

export function glyphBox(glyph: Glyph, fontSize: number): number {
  const usual = inCatalog(glyph) ? CATALOG_BOX_PER_FONT_SIZE : 1;

  return fontSize * (BOX_PER_FONT_SIZE.get(glyph) ?? usual);
}

export function glyphRoom(glyph: Glyph, fontSize: number): number {
  return inCatalog(glyph) ? fontSize * CATALOG_WIDTH_PER_FONT_SIZE : glyphBox(glyph, fontSize);
}
