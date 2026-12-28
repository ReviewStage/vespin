import {
  type EmojiToneKept,
  type EmojiToneMemory,
  withEmojiTone,
} from "@repo/features/emoji-model";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { type KeptEarlier, useAccountChoice } from "../view-choices.js";

const NO_TONES: readonly EmojiToneKept[] = [];

const NO_EARLIER_TONES: KeptEarlier<never> = [undefined, () => undefined];

export function useToneMemory(): EmojiToneMemory {
  const { value, change } = useAccountChoice(
    VIEW_CHOICE_KEY.EMOJI_TONES,
    null,
    NO_TONES,
    useAppStateSlice(selectFixtureStaged) === true,
    NO_EARLIER_TONES,
  );

  return { kept: value, keep: (picked) => change((held) => withEmojiTone(held, picked)) };
}
