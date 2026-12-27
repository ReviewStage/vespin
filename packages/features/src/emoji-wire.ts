import { MAX_EMOJI_UNITS } from "@repo/wire";

export { emojiSchema } from "@repo/wire";

const TEXT_DEFAULT_EMOJI =
  /(?!\p{Emoji_Presentation})(?:\p{Extended_Pictographic}|[#*0-9](?=\u20E3))(?![\uFE0E\uFE0F]|[\u{1F3FB}-\u{1F3FF}])/gu;

export function emojiPresentation(emoji: string): string {
  const drawn = emoji
    .replaceAll("\uFE0E", "")
    .replaceAll(TEXT_DEFAULT_EMOJI, (part) => `${part}\uFE0F`);

  return drawn.length > MAX_EMOJI_UNITS ? emoji : drawn;
}
