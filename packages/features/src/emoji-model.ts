export const NEWEST_EMOJI_VERSION = 15.1;

export const EMOJI_TONES_MOST = 100;

const WORD_BREAK = /[^\p{L}\p{N}+\-'’]+/u;

const EMOJI_RANK = {
  NAMED: 0,
  WHOLE: 1,
  PREFIX: 2,
} as const;

type EmojiRank = (typeof EMOJI_RANK)[keyof typeof EMOJI_RANK];

export const EMOJI_CATEGORY = {
  SMILEYS_PEOPLE: "smileys-people",
  NATURE: "nature",
  FOOD: "food",
  TRAVEL: "travel",
  ACTIVITIES: "activities",
  OBJECTS: "objects",
  SYMBOLS: "symbols",
  FLAGS: "flags",
} as const;

export type EmojiCategory = (typeof EMOJI_CATEGORY)[keyof typeof EMOJI_CATEGORY];

const EMOJI_CATEGORY_NAME = {
  [EMOJI_CATEGORY.SMILEYS_PEOPLE]: "Smileys & People",
  [EMOJI_CATEGORY.NATURE]: "Animals & Nature",
  [EMOJI_CATEGORY.FOOD]: "Food & Drink",
  [EMOJI_CATEGORY.TRAVEL]: "Travel & Places",
  [EMOJI_CATEGORY.ACTIVITIES]: "Activities",
  [EMOJI_CATEGORY.OBJECTS]: "Objects",
  [EMOJI_CATEGORY.SYMBOLS]: "Symbols",
  [EMOJI_CATEGORY.FLAGS]: "Flags",
} as const satisfies Record<EmojiCategory, string>;

const UNICODE_CATEGORY = new Map<string, EmojiCategory>([
  ["Smileys & Emotion", EMOJI_CATEGORY.SMILEYS_PEOPLE],
  ["People & Body", EMOJI_CATEGORY.SMILEYS_PEOPLE],
  ["Animals & Nature", EMOJI_CATEGORY.NATURE],
  ["Food & Drink", EMOJI_CATEGORY.FOOD],
  ["Travel & Places", EMOJI_CATEGORY.TRAVEL],
  ["Activities", EMOJI_CATEGORY.ACTIVITIES],
  ["Objects", EMOJI_CATEGORY.OBJECTS],
  ["Symbols", EMOJI_CATEGORY.SYMBOLS],
  ["Flags", EMOJI_CATEGORY.FLAGS],
]);

export const EMOJI_SKIN_TONE = {
  DEFAULT: "default",
  LIGHT: "light",
  MEDIUM_LIGHT: "medium-light",
  MEDIUM: "medium",
  MEDIUM_DARK: "medium-dark",
  DARK: "dark",
} as const;

type EmojiSkinTone = (typeof EMOJI_SKIN_TONE)[keyof typeof EMOJI_SKIN_TONE];

const SKIN_TONE_NAME = {
  [EMOJI_SKIN_TONE.DEFAULT]: "Default skin tone",
  [EMOJI_SKIN_TONE.LIGHT]: "Light skin tone",
  [EMOJI_SKIN_TONE.MEDIUM_LIGHT]: "Medium-light skin tone",
  [EMOJI_SKIN_TONE.MEDIUM]: "Medium skin tone",
  [EMOJI_SKIN_TONE.MEDIUM_DARK]: "Medium-dark skin tone",
  [EMOJI_SKIN_TONE.DARK]: "Dark skin tone",
} as const satisfies Record<EmojiSkinTone, string>;

export interface EmojiVariant {
  readonly tone: EmojiSkinTone;
  readonly emoji: string;
  readonly name: string;
}

export type EmojiTones = Readonly<
  Record<Exclude<EmojiSkinTone, typeof EMOJI_SKIN_TONE.DEFAULT>, string>
>;

export interface EmojiToneKept {
  readonly emoji: string;
  readonly tone: EmojiSkinTone;
}

export interface EmojiToneMemory {
  readonly kept: readonly EmojiToneKept[];
  readonly keep: (picked: EmojiToneKept) => void;
}

export type EmojiToneOf = ReadonlyMap<string, EmojiSkinTone>;

export interface EmojiDataEmoji {
  readonly emoji: string;
  readonly name: string;
  readonly version: number;
  readonly keywords: readonly string[];
  readonly shortcodes: readonly string[];
  readonly tones?: EmojiTones;
}

export interface EmojiDataGroup {
  readonly name: string;
  readonly emojis: readonly EmojiDataEmoji[];
}

export interface EmojiChoice {
  readonly emoji: string;
  readonly name: string;
  readonly terms: readonly string[];
  readonly words: readonly string[];
  readonly tones?: EmojiTones | undefined;
}

export interface EmojiGroup {
  readonly name: string;
  readonly emojis: readonly EmojiChoice[];
  readonly category?: EmojiCategory | undefined;
}

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(WORD_BREAK)
    .flatMap((word) => {
      const parts = word.split("-").filter((part) => part.length > 0);

      return parts.length > 1 ? [word, ...parts] : [word];
    })
    .filter((word) => word.length > 0);
}

function queryTerm(query: string): string {
  return query.trim().toLowerCase().replace(/^:|:$/gu, "").replace(/_/gu, " ");
}

function choiceOf(one: EmojiDataEmoji): EmojiChoice {
  const said = [one.name, ...one.keywords, ...one.shortcodes];
  const terms = said.map((term) => term.toLowerCase().replace(/_/gu, " "));

  return {
    emoji: one.emoji,
    name: one.name,
    terms,
    words: [...new Set(said.flatMap(wordsOf))],
    tones: one.tones,
  };
}

function rankOf(
  choice: EmojiChoice,
  term: string,
  tokens: readonly string[],
): EmojiRank | undefined {
  if (!tokens.every((token) => choice.words.some((word) => word.startsWith(token)))) {
    return undefined;
  }

  if (choice.terms.includes(term)) return EMOJI_RANK.NAMED;

  return tokens.every((token) => choice.words.includes(token))
    ? EMOJI_RANK.WHOLE
    : EMOJI_RANK.PREFIX;
}

export function emojiGroups(groups: readonly EmojiDataGroup[]): EmojiGroup[] {
  const drawn: EmojiGroup[] = [];

  for (const group of groups) {
    const emojis = group.emojis.filter((one) => one.version <= NEWEST_EMOJI_VERSION).map(choiceOf);
    const category = UNICODE_CATEGORY.get(group.name);
    const last = drawn.at(-1);

    if (emojis.length === 0) continue;

    if (category !== undefined && last?.category === category) {
      drawn[drawn.length - 1] = { ...last, emojis: [...last.emojis, ...emojis] };
    } else {
      const name = category === undefined ? group.name : EMOJI_CATEGORY_NAME[category];
      drawn.push({ name, emojis, category });
    }
  }

  return drawn;
}

type TonedEmoji = Pick<EmojiChoice, "emoji" | "tones">;

export function emojiVariants({ emoji, tones }: TonedEmoji): EmojiVariant[] {
  if (tones === undefined) return [];
  const worn = { ...tones, [EMOJI_SKIN_TONE.DEFAULT]: emoji };

  return Object.values(EMOJI_SKIN_TONE).map((tone) => ({
    tone,
    emoji: worn[tone],
    name: SKIN_TONE_NAME[tone],
  }));
}

export function withEmojiTone(
  kept: readonly EmojiToneKept[],
  picked: EmojiToneKept,
): EmojiToneKept[] {
  return [picked, ...kept.filter((one) => one.emoji !== picked.emoji)].slice(0, EMOJI_TONES_MOST);
}

export function emojiToneOf(kept: readonly EmojiToneKept[]): EmojiToneOf {
  return new Map(kept.map((one) => [one.emoji, one.tone]));
}

export function emojiInKeptTone(choice: TonedEmoji, tones: EmojiToneOf): string {
  const tone = tones.get(choice.emoji);

  return emojiVariants(choice).find((one) => one.tone === tone)?.emoji ?? choice.emoji;
}

export function wearsEmoji(choice: TonedEmoji, worn: string | undefined): worn is string {
  return choice.emoji === worn || emojiVariants(choice).some((one) => one.emoji === worn);
}

export function withTypedTone(choice: TonedEmoji, typed: string, tones: EmojiToneOf): EmojiToneOf {
  const variant = emojiVariants(choice).find((one) => one.emoji === typed);

  return variant === undefined ? tones : new Map([...tones, [choice.emoji, variant.tone]]);
}

export function findEmoji(groups: readonly EmojiGroup[], query: string): readonly EmojiChoice[] {
  const term = queryTerm(query);
  const tokens = wordsOf(term);

  if (tokens.length === 0) return [];

  const tiers: EmojiChoice[][] = Object.values(EMOJI_RANK).map(() => []);

  for (const choice of groups.flatMap((group) => group.emojis)) {
    const rank = rankOf(choice, term, tokens);

    if (rank !== undefined) tiers[rank]?.push(choice);
  }

  return tiers.flat();
}
