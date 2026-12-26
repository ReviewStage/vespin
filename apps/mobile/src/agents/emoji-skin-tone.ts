import { EMOJI_SKIN_TONE } from "@repo/features/emoji-model";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import type { ManagerFaceSkinTone } from "@repo/ui-native";
import { Option } from "effect";
import { useViewChoice } from "../view-choices.js";

const SKIN_TONE_REFUSED = "Couldn't keep the skin tone.";

export function useEmojiSkinTone(): ManagerFaceSkinTone {
  const { value, choose } = useViewChoice(VIEW_CHOICE_KEY.EMOJI_SKIN_TONE, null, SKIN_TONE_REFUSED);

  return {
    value: Option.getOrElse(value, () => EMOJI_SKIN_TONE.DEFAULT),
    choose: (tone) => void choose(tone),
  };
}
