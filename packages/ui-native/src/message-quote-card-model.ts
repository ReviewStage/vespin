import { ROLE_SIZE } from "./tokens/type.js";

export const QUOTE_LINES = 6;

export function foldedQuoteHeight(textScale: number): number {
  return QUOTE_LINES * ROLE_SIZE.MESSAGE.LINE_HEIGHT * textScale;
}

export function quoteFolds(wholeHeight: number, foldedHeight: number): boolean {
  return Math.floor(wholeHeight) > Math.ceil(foldedHeight);
}
