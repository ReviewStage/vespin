import { Schema as EffectSchema } from "effect";
import { generateKeyBetween } from "fractional-indexing";

export const PIN_POSITION_BOUNDS = {
  MAX_CHARS: 100,
} as const;

const KEY_DIGITS = /^[0-9A-Za-z]+$/;

export function isPinPosition(key: string): boolean {
  if (key.length > PIN_POSITION_BOUNDS.MAX_CHARS || !KEY_DIGITS.test(key)) return false;

  try {
    generateKeyBetween(key, null);

    return true;
  } catch {
    return false;
  }
}

export const pinPositionSchema = EffectSchema.String.check(EffectSchema.makeFilter(isPinPosition));
