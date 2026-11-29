// section-icon-picker.tsx -- where a sidebar section's icon is picked on iOS: the app's one icon picker (`IconPickerSheet`) over Icons and Emoji, as the panel picks a section's icon, a glyph in the swatch's ink, and Remove in its bar while the section wears one.

import type { GlyphChoice } from "@repo/features/section-icon-model";
import { glyphChoices } from "@repo/features/section-icon-model";
import {
  TASK_SECTION_ICON_KIND,
  type TaskSectionIcon,
  type TaskSectionIconColor,
} from "@repo/features/task-section-wire";
import { SECTION_ICON_COLOR_WORDS, textInkWords } from "@repo/features/task-sections-model";
import { noMatchWords } from "@repo/features/words";
import { useMemo, useState } from "react";
import { useColorScheme } from "react-native";
import { useEmoji } from "./emoji-read.js";
import { sectionGlyph } from "./glyph.js";
import { ICON_PICKER_LOOK, type IconPickerChoice, IconPickerSheet } from "./icon-picker.js";
import {
  ICON_COLORS,
  ICON_PICKER_WORDS,
  ICON_TAB,
  type IconCell,
  type IconTab,
  iconGroups,
  openingColor,
  openingTab,
  sameIcon,
} from "./section-icon-picker-model.js";
import { sectionInk } from "./section-ink.js";
import { useColors } from "./tokens/colors.js";
import { EVERY_LUCIDE_SYMBOL } from "./tokens/every-lucide-symbol.js";

/** The picker's words, the panel's own (`section-icon-picker.tsx`'s). */
const WORDS = {
  TITLE: "Section icon",
  FILTER: "Filter…",
  TABS: "Icon kind",
  COLOR: "Color",
  NONE: noMatchWords({ one: "icon or emoji", many: "icons or emoji" }),
  LOADING: "Loading emoji…",
} as const;

/** The swatch's key for the text's own ink, which a glyph wears as no color at all. */
const TEXT_INK = "text";

/** Every Lucide glyph the asset catalog holds, the suggested first, read once, the first time a picker opens. */
let everyGlyph: readonly GlyphChoice[] | undefined;

/** Every Lucide glyph the picker offers, as the panel's Icons tab lists them. */
function readGlyphs(): readonly GlyphChoice[] {
  everyGlyph ??= glyphChoices(EVERY_LUCIDE_SYMBOL);

  return everyGlyph;
}

/** The inks a glyph is drawn in, in the theme's shade: the text's own and the palette's, as the section's header draws them. */
type Inks = { readonly text: string; readonly dark: boolean };

/** The ink a glyph wears in `color`, the text's own where it has none. */
function inkOf(color: TaskSectionIconColor | undefined, inks: Inks): string {
  return color === undefined ? inks.text : sectionInk(color, inks.dark);
}

/** An icon as the icon picker draws it: its glyph in its ink, or its emoji alone. */
function iconLook(icon: TaskSectionIcon, inks: Inks): IconPickerChoice["look"] {
  return icon.kind === TASK_SECTION_ICON_KIND.EMOJI
    ? { kind: ICON_PICKER_LOOK.EMOJI, emoji: icon.emoji }
    : { kind: ICON_PICKER_LOOK.GLYPH, glyph: sectionGlyph(icon), ink: inkOf(icon.color, inks) };
}

/** An icon's cell as the icon picker draws it. */
function iconChoice(cell: IconCell, inks: Inks): IconPickerChoice {
  return { key: cell.key, label: cell.label, look: iconLook(cell.icon, inks), picked: cell.picked };
}

/** The swatch's colors, the text's own ink first, each by its name in its ink. */
function colorRow(inks: Inks) {
  return ICON_COLORS.map((color) => ({
    key: color ?? TEXT_INK,
    label: color === undefined ? textInkWords(inks.dark) : SECTION_ICON_COLOR_WORDS[color],
    fill: inkOf(color, inks),
  }));
}

/**
 * A section's icon as the panel picks it, in the app's one icon picker, as
 * the Manager face sheet picks a face: Icons and Emoji as its tabs, a filter
 * that finds both, each under its kind (`section-icon-picker-model.ts`), and
 * the text's own ink and the eight colors as the swatch beside it, opening
 * on the color the section's glyph wears. Icons offers Recent, the icons the
 * account picked last in the colors they were picked in, then the suggested
 * glyphs and every other Lucide glyph, each in the swatch's color; Emoji
 * offers every emoji by category, read the first time it is shown. A tap
 * hands the icon on where it differs from the one the sheet opened on, and
 * puts the sheet away; Remove, while the section wears an icon, hands on
 * none. The caller keeps Recent (`recent`).
 */
export function SectionIconSheet({
  icon,
  recent,
  presented,
  onDismiss,
  onPick,
}: {
  /** The icon the section wears; none for one that wears none. */
  readonly icon: TaskSectionIcon | undefined;
  /** The icons the account picked last, newest first. */
  readonly recent: readonly TaskSectionIcon[];
  readonly presented: boolean;
  readonly onDismiss: () => void;
  /** Hears the icon picked, or null for Remove. */
  readonly onPick: (icon: TaskSectionIcon | null) => void;
}) {
  const dark = useColorScheme() === "dark";
  const text = useColors().TEXT;
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<IconTab>(() => openingTab(icon));
  const [opened, setOpened] = useState(icon);
  const [color, setColor] = useState(() => openingColor(icon));
  const [shown, setShown] = useState(presented);

  // Note that a sheet a screen keeps for its sections opens over one section after another, so each opening starts on the icon it wears, its tab and its color, as React keeps what an earlier render saw.
  if (presented !== shown) {
    setShown(presented);

    if (presented) {
      setTab(openingTab(icon));
      setOpened(icon);
      setColor(openingColor(icon));
    }
  }

  const searching = query.trim() !== "";
  const emoji = useEmoji(presented && (searching || tab === ICON_TAB.EMOJI));
  const inks = useMemo(() => ({ text, dark }), [text, dark]);

  const groups = useMemo(
    () => iconGroups({ tab, query, recent, standing: opened, color, glyphs: readGlyphs(), emoji }),
    [tab, query, recent, opened, color, emoji],
  );

  const choices = useMemo(
    () =>
      groups.map((group) => ({
        key: group.key,
        name: group.name,
        choices: group.cells.map((cell) => iconChoice(cell, inks)),
      })),
    [groups, inks],
  );

  const colors = useMemo(() => colorRow(inks), [inks]);

  const tabs = [
    { tab: ICON_TAB.ICONS, label: ICON_PICKER_WORDS.ICONS },
    { tab: ICON_TAB.EMOJI, label: ICON_PICKER_WORDS.EMOJI },
  ];

  const waiting = emoji === undefined && (searching || tab === ICON_TAB.EMOJI);

  // Note that the filter's words go with the sheet, as its field does, so it opens again on every section.
  const dismiss = () => {
    setQuery("");
    onDismiss();
  };

  return (
    <IconPickerSheet
      title={WORDS.TITLE}
      presented={presented}
      onClose={dismiss}
      onRemove={
        opened === undefined
          ? undefined
          : () => {
              onPick(null);
              dismiss();
            }
      }
      tabs={{
        label: WORDS.TABS,
        scopes: tabs.map((each) => ({
          label: each.label,
          selected: each.tab === tab,
          onPress: () => setTab(each.tab),
        })),
      }}
      filterPrompt={WORDS.FILTER}
      onQuery={setQuery}
      swatch={
        tab === ICON_TAB.EMOJI && !searching
          ? undefined
          : {
              label: WORDS.COLOR,
              colors,
              chosen: color ?? TEXT_INK,
              onChoose: (key) => setColor(ICON_COLORS.find((each) => (each ?? TEXT_INK) === key)),
            }
      }
      empty={waiting && groups.length === 0 ? WORDS.LOADING : WORDS.NONE}
      groups={choices}
      onPick={(group, key) => {
        const picked = groups
          .find((each) => each.key === group)
          ?.cells.find((each) => each.key === key)?.icon;

        if (picked === undefined) return;

        // Note that a tap measures the pick against the icon the sheet opened on, never the live one another client may have changed since, and a pick of the same icon writes nothing.
        if (!sameIcon(opened, picked)) onPick(picked);
        dismiss();
      }}
    />
  );
}
