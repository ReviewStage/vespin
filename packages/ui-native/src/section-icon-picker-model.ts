import {
  type EmojiChoice,
  type EmojiGroup,
  type EmojiToneOf,
  type EmojiVariant,
  emojiInKeptTone,
  emojiVariants,
  findEmoji,
  wearsEmoji,
  withTypedTone,
} from "@repo/features/emoji-model";
import { emojiSchema } from "@repo/features/emoji-wire";
import { searchTokens } from "@repo/features/search-tokens";
import {
  findGlyphs,
  type GlyphChoice,
  glyphKey,
  isSuggestedGlyph,
} from "@repo/features/section-icon-model";
import {
  TASK_SECTION_ICON_COLOR,
  TASK_SECTION_ICON_KIND,
  type TaskSectionIcon,
  type TaskSectionIconColor,
} from "@repo/features/task-section-wire";
import { sectionGlyphWords } from "@repo/features/task-sections-model";
import { Schema } from "effect";

export const ICON_TAB = {
  ICONS: "icons",
  EMOJI: "emoji",
} as const;

export type IconTab = (typeof ICON_TAB)[keyof typeof ICON_TAB];

export const ICON_PICKER_WORDS = {
  ICONS: "Icons",
  EMOJI: "Emoji",
  RECENT: "Recent",
  SUGGESTED: "Suggested",
  ALL_ICONS: "All icons",
} as const;

export const ICON_COLORS: readonly (TaskSectionIconColor | undefined)[] = [
  undefined,
  ...Object.values(TASK_SECTION_ICON_COLOR),
];

const isEmoji = Schema.is(emojiSchema);

export type IconCell = {
  readonly key: string;
  readonly label: string;
  readonly icon: TaskSectionIcon;
  readonly picked: boolean;
  readonly variants?: readonly EmojiVariant[] | undefined;
};

export type IconGroup = {
  readonly key: string;
  readonly name: string;
  readonly cells: readonly IconCell[];
};

export type IconPickerState = {
  readonly tab: IconTab;
  readonly query: string;
  readonly recent: readonly TaskSectionIcon[];
  readonly standing: TaskSectionIcon | undefined;
  readonly color: TaskSectionIconColor | undefined;
  readonly glyphs: readonly GlyphChoice[];
  readonly emoji: readonly EmojiGroup[] | undefined;
  readonly tones: EmojiToneOf;
};

function lookKey(icon: TaskSectionIcon): string {
  return icon.kind === TASK_SECTION_ICON_KIND.EMOJI ? icon.emoji : glyphKey(icon.glyph);
}

function sameLook(one: TaskSectionIcon | undefined, other: TaskSectionIcon): boolean {
  return one !== undefined && one.kind === other.kind && lookKey(one) === lookKey(other);
}

function glyphIcon(glyph: string, color: TaskSectionIconColor | undefined): TaskSectionIcon {
  return color === undefined
    ? { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph }
    : { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph, color };
}

export function sameIcon(one: TaskSectionIcon | undefined, other: TaskSectionIcon): boolean {
  if (one?.kind === TASK_SECTION_ICON_KIND.GLYPH && other.kind === TASK_SECTION_ICON_KIND.GLYPH)
    return one.glyph === other.glyph && one.color === other.color;

  return (
    one?.kind === TASK_SECTION_ICON_KIND.EMOJI &&
    other.kind === TASK_SECTION_ICON_KIND.EMOJI &&
    one.emoji === other.emoji
  );
}

function iconLabel(icon: TaskSectionIcon): string {
  return icon.kind === TASK_SECTION_ICON_KIND.EMOJI ? icon.emoji : sectionGlyphWords(icon.glyph);
}

function cell(icon: TaskSectionIcon, standing: TaskSectionIcon | undefined): IconCell {
  return { key: lookKey(icon), label: iconLabel(icon), icon, picked: sameLook(standing, icon) };
}

function glyphCells(glyphs: readonly GlyphChoice[], state: IconPickerState): IconCell[] {
  return glyphs.map((one) => cell(glyphIcon(one.glyph, state.color), state.standing));
}

export function emojiIcon(emoji: string): TaskSectionIcon {
  return { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji };
}

function emojiCell(one: Pick<EmojiChoice, "emoji" | "tones">, state: IconPickerState): IconCell {
  const { standing } = state;
  const worn = standing?.kind === TASK_SECTION_ICON_KIND.EMOJI ? standing.emoji : undefined;
  const drawn = wearsEmoji(one, worn) ? worn : emojiInKeptTone(one, state.tones);

  return { ...cell(emojiIcon(drawn), standing), key: one.emoji, variants: emojiVariants(one) };
}

function group(name: string, cells: readonly IconCell[]): readonly IconGroup[] {
  return cells.length === 0 ? [] : [{ key: name, name, cells }];
}

function foundGroups(state: IconPickerState): readonly IconGroup[] {
  const typed = state.query.trim();

  const listed = (state.emoji ?? [])
    .flatMap((each) => each.emojis)
    .find((one) => wearsEmoji(one, typed));

  const typedOne = isEmoji(typed) ? [listed ?? { emoji: typed }] : [];
  const named = findEmoji(state.emoji ?? [], state.query).filter((one) => one.emoji !== typed);

  const emoji = [
    ...typedOne.map((one) =>
      emojiCell(one, { ...state, tones: withTypedTone(one, typed, state.tones) }),
    ),
    ...named.map((one) => emojiCell(one, state)),
  ];

  return [
    ...group(ICON_PICKER_WORDS.ICONS, glyphCells(findGlyphs(state.glyphs, state.query), state)),
    ...group(ICON_PICKER_WORDS.EMOJI, emoji),
  ];
}

export function iconGroups(state: IconPickerState): readonly IconGroup[] {
  if (searchTokens(state.query).length > 0) return foundGroups(state);

  if (state.tab === ICON_TAB.EMOJI)
    return (state.emoji ?? []).flatMap((one) =>
      group(
        one.name,
        one.emojis.map((each) => emojiCell(each, state)),
      ),
    );

  const suggested = state.glyphs.filter((one) => isSuggestedGlyph(one.glyph));
  const rest = state.glyphs.filter((one) => !isSuggestedGlyph(one.glyph));

  return [
    ...group(
      ICON_PICKER_WORDS.RECENT,
      state.recent.map((one) => cell(one, state.standing)),
    ),
    ...group(ICON_PICKER_WORDS.SUGGESTED, glyphCells(suggested, state)),
    ...group(ICON_PICKER_WORDS.ALL_ICONS, glyphCells(rest, state)),
  ];
}

export function openingTab(standing: TaskSectionIcon | undefined): IconTab {
  return standing?.kind === TASK_SECTION_ICON_KIND.EMOJI ? ICON_TAB.EMOJI : ICON_TAB.ICONS;
}

export function openingColor(
  standing: TaskSectionIcon | undefined,
): TaskSectionIconColor | undefined {
  return standing?.kind === TASK_SECTION_ICON_KIND.GLYPH ? standing.color : undefined;
}
