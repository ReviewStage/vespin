import { type EmojiToneMemory, emojiToneOf } from "@repo/features/emoji-model";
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
import { readGlyphs } from "./glyph-choices.js";
import { ICON_PICKER_LOOK, type IconPickerChoice, IconPickerSheet } from "./icon-picker.js";
import {
  emojiIcon,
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

const WORDS = {
  TITLE: "Section icon",
  FILTER: "Filter…",
  TABS: "Icon kind",
  COLOR: "Color",
  NONE: noMatchWords({ one: "icon or emoji", many: "icons or emoji" }),
  LOADING: "Loading emoji…",
} as const;

const TEXT_INK = "text";

type Inks = { readonly text: string; readonly dark: boolean };

function inkOf(color: TaskSectionIconColor | undefined, inks: Inks): string {
  return color === undefined ? inks.text : sectionInk(color, inks.dark);
}

function iconLook(icon: TaskSectionIcon, inks: Inks): IconPickerChoice["look"] {
  return icon.kind === TASK_SECTION_ICON_KIND.EMOJI
    ? { kind: ICON_PICKER_LOOK.EMOJI, emoji: icon.emoji }
    : { kind: ICON_PICKER_LOOK.GLYPH, glyph: sectionGlyph(icon), ink: inkOf(icon.color, inks) };
}

function iconChoice(cell: IconCell, inks: Inks): IconPickerChoice {
  return {
    key: cell.key,
    label: cell.label,
    look: iconLook(cell.icon, inks),
    picked: cell.picked,
    variants: cell.variants,
  };
}

function colorRow(inks: Inks) {
  return ICON_COLORS.map((color) => ({
    key: color ?? TEXT_INK,
    label: color === undefined ? textInkWords(inks.dark) : SECTION_ICON_COLOR_WORDS[color],
    fill: inkOf(color, inks),
  }));
}

export function SectionIconSheet({
  icon,
  recent,
  toneMemory,
  presented,
  onDismiss,
  onPick,
}: {
  readonly icon: TaskSectionIcon | undefined;
  readonly recent: readonly TaskSectionIcon[];
  readonly toneMemory: EmojiToneMemory;
  readonly presented: boolean;
  readonly onDismiss: () => void;
  readonly onPick: (icon: TaskSectionIcon | null) => void;
}) {
  const dark = useColorScheme() === "dark";
  const text = useColors().TEXT;
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<IconTab>(() => openingTab(icon));
  const [opened, setOpened] = useState(icon);
  const [color, setColor] = useState(() => openingColor(icon));
  const [shown, setShown] = useState(presented);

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
  const tones = useMemo(() => emojiToneOf(toneMemory.kept), [toneMemory.kept]);
  const inks = useMemo(() => ({ text, dark }), [text, dark]);

  const groups = useMemo(
    () =>
      iconGroups({
        tab,
        query,
        recent,
        standing: opened,
        color,
        glyphs: readGlyphs(),
        emoji,
        tones,
      }),
    [tab, query, recent, opened, color, emoji, tones],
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
      onPick={(group, key, variant) => {
        const picked =
          variant === undefined
            ? groups.find((each) => each.key === group)?.cells.find((each) => each.key === key)
                ?.icon
            : emojiIcon(variant.emoji);

        if (picked === undefined) return;

        if (variant !== undefined) toneMemory.keep({ emoji: key, tone: variant.tone });

        if (!sameIcon(opened, picked)) onPick(picked);
        dismiss();
      }}
    />
  );
}
