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

const TEXT_DEFAULT_EMOJI =
  /(?!\p{Emoji_Presentation})(?:\p{Extended_Pictographic}|[#*0-9](?=\u20E3))(?![\uFE0E\uFE0F])/gu;

export function emojiPresentation(emoji: string): string {
  const drawn = emoji
    .replaceAll("\uFE0E", "")
    .replaceAll(TEXT_DEFAULT_EMOJI, (part) => `${part}\uFE0F`);

  return drawn.length > MAX_EMOJI_UNITS ? emoji : drawn;
}
