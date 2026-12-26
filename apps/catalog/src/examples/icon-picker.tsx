import {
  CHOICE_BAR_LOOK,
  ChoiceBar,
  IconPicker,
  IconPickerCategories,
  type IconPickerCategory,
  IconPickerChoice,
  type IconPickerColor,
  IconPickerColors,
  IconPickerGroup,
  NOTE_LINE_LOOK,
  NoteLine,
  useIconPickerFrame,
} from "@repo/ui";
import {
  BookmarkIcon,
  BugIcon,
  FlagIcon,
  GLYPH,
  HeartIcon,
  type LucideIcon,
  RocketIcon,
  StarIcon,
  ZapIcon,
} from "@repo/ui/icons";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const GROUPS: readonly { name: string; glyphs: readonly { label: string; Glyph: LucideIcon }[] }[] =
  [
    {
      name: "Marks",
      glyphs: [
        { label: "Star", Glyph: StarIcon },
        { label: "Bookmark", Glyph: BookmarkIcon },
        { label: "Flag", Glyph: FlagIcon },
        { label: "Heart", Glyph: HeartIcon },
      ],
    },
    {
      name: "Work",
      glyphs: [
        { label: "Rocket", Glyph: RocketIcon },
        { label: "Zap", Glyph: ZapIcon },
        { label: "Bug", Glyph: BugIcon },
      ],
    },
  ];

const INKS = {
  TEXT: "text-foreground",
  RED: "text-danger",
  PURPLE: "text-merged",
} as const;

type Ink = (typeof INKS)[keyof typeof INKS];

const COLORS: readonly IconPickerColor<Ink>[] = [
  { value: INKS.TEXT, label: "White" },
  { value: INKS.RED, label: "Red" },
  { value: INKS.PURPLE, label: "Purple" },
];

interface EmojiGroup extends IconPickerCategory {
  readonly emojis: readonly { readonly emoji: string; readonly name: string }[];
}

const EMOJI: readonly EmojiGroup[] = [
  {
    name: "Smileys",
    glyph: GLYPH.EMOJI_SMILEYS_PEOPLE,
    emojis: [
      { emoji: "😀", name: "Grinning face" },
      { emoji: "😎", name: "Smiling face with sunglasses" },
      { emoji: "🤔", name: "Thinking face" },
    ],
  },
  {
    name: "Travel",
    glyph: GLYPH.EMOJI_TRAVEL,
    emojis: [
      { emoji: "🚀", name: "Rocket" },
      { emoji: "🛻", name: "Pickup truck" },
    ],
  },
];

const ALL_EMOJI = EMOJI.flatMap((group) => group.emojis);

const RECENT_EMOJI = "🚀";

const TAB = {
  ICONS: "icons",
  EMOJI: "emoji",
} as const;

type Tab = (typeof TAB)[keyof typeof TAB];

function EmojiGroups({
  chosen,
  onEmoji,
}: {
  chosen: string | undefined;
  onEmoji: (emoji: string) => void;
}): React.JSX.Element {
  const boxes = useRef<(HTMLElement | null)[]>([]);
  const { band, scroller } = useIconPickerFrame();
  const stop = ALL_EMOJI.find((one) => one.emoji === chosen) ?? ALL_EMOJI[0];

  return (
    <>
      {band === null || scroller === null
        ? null
        : createPortal(
            <IconPickerCategories categories={EMOJI} groups={boxes} scroller={scroller} />,
            band,
          )}
      {EMOJI.map((group, at) => (
        <IconPickerGroup
          key={group.name}
          name={group.name}
          ref={(box) => {
            boxes.current[at] = box;
          }}
        >
          {group.emojis.map((one) => (
            <IconPickerChoice
              key={one.emoji}
              label={one.name}
              pressed={one.emoji === chosen}
              stop={one === stop}
              face={<span className="font-emoji">{one.emoji}</span>}
              onPress={() => onEmoji(one.emoji)}
            />
          ))}
        </IconPickerGroup>
      ))}
    </>
  );
}

type Chosen = { glyph: string; ink: Ink } | { emoji: string };

function IconPickers(): React.JSX.Element {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Chosen>({ glyph: "Star", ink: INKS.PURPLE });
  const [opened, setOpened] = useState<string | undefined>(undefined);
  const [tab, setTab] = useState<Tab>(TAB.ICONS);
  const words = query.trim().toLowerCase();
  const chosenGlyph = "glyph" in chosen ? chosen : undefined;
  const chosenEmoji = "emoji" in chosen ? chosen.emoji : undefined;
  const all = GROUPS.flatMap((group) => group.glyphs);
  const found = all.filter((glyph) => glyph.label.toLowerCase().includes(words));
  const foundEmoji = ALL_EMOJI.filter((one) => one.name.toLowerCase().includes(words));

  const stopAt =
    chosenEmoji === RECENT_EMOJI
      ? RECENT_EMOJI
      : (all.find((glyph) => glyph.label === chosenGlyph?.glyph) ?? all[0])?.label;

  const cell = ({ label, Glyph }: { label: string; Glyph: LucideIcon }, stop: boolean) => (
    <IconPickerChoice
      key={label}
      label={label}
      pressed={label === chosenGlyph?.glyph}
      stop={stop}
      face={<Glyph className={label === chosenGlyph?.glyph ? chosenGlyph.ink : undefined} />}
      popup
      flyout={
        opened === label
          ? {
              label: `${label} color`,
              content: (
                <IconPickerColors
                  colors={COLORS}
                  starts={label === chosenGlyph?.glyph ? chosenGlyph.ink : INKS.TEXT}
                  face={(ink) => <Glyph className={ink} />}
                  onColor={(ink) => {
                    setChosen({ glyph: label, ink });
                    setOpened(undefined);
                  }}
                />
              ),
              onClose: () => setOpened(undefined),
            }
          : undefined
      }
      onPress={() => setOpened(opened === label ? undefined : label)}
    />
  );

  return (
    <CatalogSection id="icon-picker" title="Picking">
      <IconPicker
        searchLabel="Search icons and emoji"
        query={query}
        onQuery={(next) => {
          setOpened(undefined);
          setQuery(next);
        }}
        bar={
          <ChoiceBar<Tab>
            label="Icon kind"
            items={[
              { value: TAB.ICONS, label: "Icons" },
              { value: TAB.EMOJI, label: "Emoji" },
            ]}
            value={tab}
            onChange={(next) => {
              setOpened(undefined);
              setTab(next);
            }}
            look={CHOICE_BAR_LOOK.SEGMENTED}
          />
        }
        legend={tab === TAB.ICONS ? "Icons" : "Emoji"}
      >
        {words === "" && tab === TAB.EMOJI ? (
          <EmojiGroups chosen={chosenEmoji} onEmoji={(emoji) => setChosen({ emoji })} />
        ) : words === "" ? (
          <>
            <IconPickerGroup name="Recent">
              <IconPickerChoice
                label={RECENT_EMOJI}
                pressed={chosenEmoji === RECENT_EMOJI}
                stop={stopAt === RECENT_EMOJI}
                face={<span className="font-emoji">{RECENT_EMOJI}</span>}
                onPress={() => setChosen({ emoji: RECENT_EMOJI })}
              />
              <IconPickerChoice
                label="Heart, red"
                pressed={chosenGlyph?.glyph === "Heart" && chosenGlyph.ink === INKS.RED}
                stop={false}
                face={<HeartIcon className={INKS.RED} />}
                onPress={() => setChosen({ glyph: "Heart", ink: INKS.RED })}
              />
            </IconPickerGroup>
            {GROUPS.map((group) => (
              <IconPickerGroup key={group.name} name={group.name}>
                {group.glyphs.map((glyph) => cell(glyph, glyph.label === stopAt))}
              </IconPickerGroup>
            ))}
          </>
        ) : (
          <>
            {found.length === 0 ? null : (
              <IconPickerGroup name="Icons">
                {found.map((glyph, at) => cell(glyph, at === 0))}
              </IconPickerGroup>
            )}
            {foundEmoji.length === 0 ? null : (
              <IconPickerGroup name="Emoji">
                {foundEmoji.map((one, at) => (
                  <IconPickerChoice
                    key={one.emoji}
                    label={one.name}
                    pressed={one.emoji === chosenEmoji}
                    stop={found.length === 0 && at === 0}
                    face={<span className="font-emoji">{one.emoji}</span>}
                    onPress={() => setChosen({ emoji: one.emoji })}
                  />
                ))}
              </IconPickerGroup>
            )}
            {found.length === 0 && foundEmoji.length === 0 ? (
              <NoteLine look={NOTE_LINE_LOOK.LIST}>No icons or emoji match.</NoteLine>
            ) : null}
          </>
        )}
      </IconPicker>
    </CatalogSection>
  );
}

export const ICON_PICKER_EXAMPLE: Example = {
  id: "icon-picker",
  title: "Icon picker",
  Render: IconPickers,
};
