import { Schema as EffectSchema } from "effect";

export const MAX_EMOJI_UNITS = 32;

const EMOJI_PART = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

function isOneEmoji(text: string): boolean {
  if (!EMOJI_PART.test(text)) return false;
  const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text);

  return [...graphemes].length === 1;
}

export const emojiSchema = EffectSchema.Trim.check(
  EffectSchema.isMaxLength(MAX_EMOJI_UNITS),
  EffectSchema.makeFilter(isOneEmoji),
);
