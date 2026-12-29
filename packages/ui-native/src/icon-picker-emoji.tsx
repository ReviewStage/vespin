import { EMOJI_DATA } from "@repo/features/emoji-data";
import {
  EMOJI_CATEGORY,
  type EmojiCategory,
  type EmojiChoice,
  type EmojiGroup,
  emojiGroups,
  emojiInKeptTone,
  emojiVariants,
  findEmoji,
} from "@repo/features/emoji-model";
import { useMemo, useState } from "react";
import { useEmojiTones } from "./emoji-tones.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { ICON_PICKER_LOOK, IconPickerSheet } from "./icon-picker.js";

const EMOJI_WORDS = {
  SEARCH: "Search emoji",
  NONE: "No emoji found",
} as const;

const CATEGORY_GLYPH = {
  [EMOJI_CATEGORY.SMILEYS_PEOPLE]: GLYPH.EMOJI_SMILEYS_PEOPLE,
  [EMOJI_CATEGORY.NATURE]: GLYPH.EMOJI_NATURE,
  [EMOJI_CATEGORY.FOOD]: GLYPH.EMOJI_FOOD,
  [EMOJI_CATEGORY.TRAVEL]: GLYPH.EMOJI_TRAVEL,
  [EMOJI_CATEGORY.ACTIVITIES]: GLYPH.EMOJI_ACTIVITIES,
  [EMOJI_CATEGORY.OBJECTS]: GLYPH.EMOJI_OBJECTS,
  [EMOJI_CATEGORY.SYMBOLS]: GLYPH.EMOJI_SYMBOLS,
  [EMOJI_CATEGORY.FLAGS]: GLYPH.EMOJI_FLAGS,
} as const satisfies Record<EmojiCategory, Glyph>;

function groupGlyph(group: EmojiGroup): Glyph {
  return group.category === undefined ? GLYPH.EMOJI_LEAD : CATEGORY_GLYPH[group.category];
}

const FOUND_GROUP = "Emoji";

const VARIATION_SELECTOR = /️/gu;

let groups: readonly EmojiGroup[] | undefined;

function allEmoji(): readonly EmojiGroup[] {
  groups ??= emojiGroups(EMOJI_DATA);

  return groups;
}

function bareEmoji(emoji: string): string {
  return emoji.replace(VARIATION_SELECTOR, "");
}

function typedEmoji(query: string): EmojiChoice | undefined {
  const typed = bareEmoji(query.trim());

  if (typed === "") return undefined;

  return allEmoji()
    .flatMap((group) => group.emojis)
    .find((one) => bareEmoji(one.emoji) === typed);
}

function listedFor(query: string, lead: EmojiGroup | undefined): readonly EmojiGroup[] {
  const typed = typedEmoji(query);
  const found = findEmoji(allEmoji(), query).filter((one) => one.emoji !== typed?.emoji);
  const finds = typed === undefined ? found : [typed, ...found];

  if (finds.length > 0) return [{ name: FOUND_GROUP, emojis: finds }];

  if (query.trim() !== "") return [];

  return lead === undefined ? allEmoji() : [lead, ...allEmoji()];
}

export function IconPickerEmojiSheet({
  title,
  presented,
  lead,
  chosen,
  onPick,
  onDismiss,
}: {
  readonly title: string;
  readonly presented: boolean;
  readonly lead?: EmojiGroup | undefined;
  readonly chosen: ReadonlySet<string>;
  readonly onPick: (emoji: string) => void;
  readonly onDismiss: () => void;
}) {
  const { tones, keep } = useEmojiTones();
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState(presented);

  if (presented && !opened) setOpened(true);

  const listed = useMemo(() => (opened ? listedFor(query, lead) : []), [opened, query, lead]);

  const ringed = useMemo(() => new Set([...chosen].map(bareEmoji)), [chosen]);

  if (!opened) return null;

  return (
    <IconPickerSheet
      title={title}
      filterPrompt={EMOJI_WORDS.SEARCH}
      empty={EMOJI_WORDS.NONE}
      presented={presented}
      onClose={onDismiss}
      onQuery={setQuery}
      groups={listed.map((group) => ({
        key: group.name,
        name: group.name,
        glyph: groupGlyph(group),
        choices: group.emojis.map((one) => {
          const emoji = emojiInKeptTone(one, tones);

          return {
            key: one.emoji,
            label: one.name,
            look: { kind: ICON_PICKER_LOOK.EMOJI, emoji },
            picked: ringed.has(bareEmoji(emoji)),
            variants: emojiVariants(one),
          };
        }),
      }))}
      onPick={(_group, key, variant) => {
        if (variant !== undefined) keep({ emoji: key, tone: variant.tone });
        onPick(variant?.emoji ?? key);
      }}
    />
  );
}
