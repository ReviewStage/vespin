import { GLYPH, type Glyph } from "./glyph.js";

export const PUSH_ROW_GOES = {
  PAGE: GLYPH.DISCLOSURE,
  OUT: GLYPH.GOES_OUT,
  STAR: GLYPH.STAR,
} as const satisfies Record<string, Glyph>;

export type PushRowGoes = (typeof PUSH_ROW_GOES)[keyof typeof PUSH_ROW_GOES];
