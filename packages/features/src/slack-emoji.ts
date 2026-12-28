import { Struct } from "effect";
import {
  EMOJI_SKIN_TONE,
  type EmojiDataGroup,
  type EmojiTones,
  type EmojiVariant,
} from "./emoji-model.js";

export interface SlackEmoji {
  readonly emoji: string;
  readonly name: string;
}

export type SlackEmojiTable = readonly (readonly [
  emoji: string,
  name: string,
  ...aliases: string[],
])[];

export interface SlackEmojiIndex {
  readonly byName: (name: string) => SlackEmoji | undefined;
  readonly byEmoji: (emoji: string) => SlackEmoji | undefined;
}

const SLACK_TONE_MARK = "::";

const SLACK_TONE_SUFFIX = {
  [EMOJI_SKIN_TONE.LIGHT]: "::skin-tone-2",
  [EMOJI_SKIN_TONE.MEDIUM_LIGHT]: "::skin-tone-3",
  [EMOJI_SKIN_TONE.MEDIUM]: "::skin-tone-4",
  [EMOJI_SKIN_TONE.MEDIUM_DARK]: "::skin-tone-5",
  [EMOJI_SKIN_TONE.DARK]: "::skin-tone-6",
} as const satisfies EmojiTones;

export function slackTonedName(name: string, tone: EmojiVariant["tone"]): string {
  return tone === EMOJI_SKIN_TONE.DEFAULT ? name : `${name}${SLACK_TONE_SUFFIX[tone]}`;
}

export interface SlackNameParts {
  readonly base: string;
  readonly suffix: string;
}

export function slackNameParts(name: string): SlackNameParts {
  const at = name.indexOf(SLACK_TONE_MARK);

  return at === -1
    ? { base: name, suffix: "" }
    : { base: name.slice(0, at), suffix: name.slice(at) };
}

const COLONS = /^:|:$/gu;

export function emojiNameOf(written: string): string {
  return written.trim().replace(COLONS, "");
}

const VARIATION_SELECTOR = /️/gu;

function bareEmoji(emoji: string): string {
  return emoji.replace(VARIATION_SELECTOR, "");
}

export function slackEmojiIndex(
  table: SlackEmojiTable,
  groups: readonly EmojiDataGroup[],
): SlackEmojiIndex {
  const tonesOf = new Map(
    groups.flatMap((group) => group.emojis.map((one) => [one.emoji, one.tones] as const)),
  );

  const names = new Map<string, SlackEmoji>();
  const emoji = new Map<string, SlackEmoji>();

  for (const [face, name, ...aliases] of table) {
    const tones = tonesOf.get(face);

    const worn = [
      { face, suffix: "" },
      ...(tones === undefined
        ? []
        : Struct.keys(SLACK_TONE_SUFFIX).map((tone) => ({
            face: tones[tone],
            suffix: SLACK_TONE_SUFFIX[tone],
          }))),
    ];

    for (const { face: shown, suffix } of worn) {
      const one = { emoji: shown, name: `${name}${suffix}` };

      for (const each of [name, ...aliases]) names.set(`${each}${suffix}`, one);
      emoji.set(bareEmoji(shown), one);
    }
  }

  return {
    byName: (name) => names.get(name),
    byEmoji: (face) => emoji.get(bareEmoji(face.trim())),
  };
}
