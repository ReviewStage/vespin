import {
  type EmojiToneKept,
  type EmojiToneMemory,
  withEmojiTone,
} from "@repo/features/emoji-model";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { useRecentChoice } from "../recent-choice.js";

const TONE_REFUSED = "Couldn't keep the skin tone.";

const NO_TONES: readonly EmojiToneKept[] = [];

export function useToneMemory(): EmojiToneMemory {
  const { recent, keep } = useRecentChoice(
    VIEW_CHOICE_KEY.EMOJI_TONES,
    NO_TONES,
    TONE_REFUSED,
    withEmojiTone,
  );

  return { kept: recent, keep };
}
