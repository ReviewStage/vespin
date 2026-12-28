import {
  type EmojiToneMemory,
  type EmojiToneOf,
  type EmojiVariant,
  emojiToneOf,
} from "@repo/features/emoji-model";
import { glyphKey, recentIcons } from "@repo/features/section-icon-model";
import {
  TASK_SECTION_ICON_COLOR,
  TASK_SECTION_ICON_KIND,
  type TaskSectionIcon,
  type TaskSectionIconColor,
  taskSectionIconSchema,
} from "@repo/features/task-section-wire";
import {
  REMOVE_SECTION_ICON,
  SECTION_ICON_COLOR_WORDS,
  sectionGlyphWords,
  textInkWords,
} from "@repo/features/task-sections-model";
import { VIEW_CHOICE_KEY, VIEW_CHOICE_LIST_BOUNDS } from "@repo/features/view-choice-wire";
import { noMatchWords } from "@repo/features/words";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonSize,
  type ButtonVariant,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  IconPicker,
  IconPickerChoice,
  type IconPickerColor,
  IconPickerColors,
  IconPickerGroup,
  PopoverIconButton,
} from "@repo/ui";
import { drawnDark } from "@repo/ui/appearance";
import { SmilePlusIcon } from "@repo/ui/icons";
import { Schema } from "effect";
import { memo, type RefObject, useCallback, useId, useMemo, useRef, useState } from "react";
import {
  IconPickerEmoji,
  IconPickerEmojiChoice,
  type IconPickerEmojiFlyouts,
  useEmojiGroups,
} from "../icon-picker/icon-picker-emoji.js";
import {
  type IconPickerGlyphColors,
  IconPickerGlyphs,
  type IconPickerOpenedGlyph,
  NamedGlyph,
  useGlyphsFound,
} from "../icon-picker/icon-picker-glyphs.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { keptKey, useKeptLeaving } from "../use-kept.js";
import { useAccountChoice } from "../view-choices.js";
import { useToneMemory } from "./emoji-tones.js";

const ICON_TAB = {
  ICONS: "icons",
  EMOJI: "emoji",
} as const;

type IconTab = (typeof ICON_TAB)[keyof typeof ICON_TAB];

const RECENT = "Recent";

const NO_MATCH_EITHER = noMatchWords({ one: "icon or emoji", many: "icons or emoji" });

export function sectionGlyph(icon: TaskSectionIcon | undefined): React.JSX.Element | undefined {
  if (icon === undefined) return undefined;

  if (icon.kind === TASK_SECTION_ICON_KIND.EMOJI) {
    return (
      <span
        className="sidebar-section-emoji grid size-control-icon place-items-center text-caption-inline leading-none"
        aria-hidden="true"
      >
        {icon.emoji}
      </span>
    );
  }

  return <NamedGlyph glyph={icon.glyph} color={icon.color} />;
}

const KEPT_RECENT = keptKey(
  "app.recentSectionIcons",
  Schema.fromJsonString(Schema.Array(taskSectionIconSchema)),
);

const NO_RECENT: readonly TaskSectionIcon[] = [];

interface RecentIcons {
  readonly recent: readonly TaskSectionIcon[];
  readonly keep: (icon: TaskSectionIcon) => void;
}

function useRecentIcons(): RecentIcons {
  const [left, forgetLeft] = useKeptLeaving(KEPT_RECENT);

  const { value, change } = useAccountChoice(
    VIEW_CHOICE_KEY.RECENT_SECTION_ICONS,
    null,
    NO_RECENT,
    useAppStateSlice(selectFixtureStaged) === true,
    [left?.slice(0, VIEW_CHOICE_LIST_BOUNDS.RECENT), forgetLeft],
  );

  return {
    recent: value,
    keep: (icon) => change((held) => recentIcons(held, icon, VIEW_CHOICE_LIST_BOUNDS.RECENT)),
  };
}

function chosenGlyph(icon: TaskSectionIcon | undefined, glyph: string): boolean {
  return icon?.kind === TASK_SECTION_ICON_KIND.GLYPH && glyphKey(icon.glyph) === glyphKey(glyph);
}

function chosenEmoji(icon: TaskSectionIcon | undefined, emoji: string): boolean {
  return icon?.kind === TASK_SECTION_ICON_KIND.EMOJI && icon.emoji === emoji;
}

function chosenEmojiOf(icon: TaskSectionIcon | undefined): string | undefined {
  return icon?.kind === TASK_SECTION_ICON_KIND.EMOJI ? icon.emoji : undefined;
}

function chosenIcon(icon: TaskSectionIcon | undefined, one: TaskSectionIcon): boolean {
  return one.kind === TASK_SECTION_ICON_KIND.EMOJI
    ? chosenEmoji(icon, one.emoji)
    : chosenGlyph(icon, one.glyph);
}

function glyphIcon(glyph: string, color: TaskSectionIconColor | undefined): TaskSectionIcon {
  return {
    kind: TASK_SECTION_ICON_KIND.GLYPH,
    glyph,
    ...(color === undefined ? undefined : { color }),
  };
}

function chosenGlyphOf(icon: TaskSectionIcon | undefined): string | undefined {
  return icon?.kind === TASK_SECTION_ICON_KIND.GLYPH ? icon.glyph : undefined;
}

const GLYPH_COLORS: readonly (TaskSectionIconColor | undefined)[] = [
  undefined,
  ...Object.values(TASK_SECTION_ICON_COLOR),
];

function textInkLabel(): string {
  return textInkWords(drawnDark());
}

function glyphColors(
  glyph: string,
  starts: TaskSectionIconColor | undefined,
  onColor: (color: TaskSectionIconColor | undefined) => void,
): React.JSX.Element {
  const colors: readonly IconPickerColor<TaskSectionIconColor | undefined>[] = GLYPH_COLORS.map(
    (value) => ({
      value,
      label: value === undefined ? textInkLabel() : SECTION_ICON_COLOR_WORDS[value],
    }),
  );

  return (
    <IconPickerColors
      colors={colors}
      starts={starts}
      face={(value) => <NamedGlyph glyph={glyph} color={value} />}
      onColor={onColor}
    />
  );
}

interface EmojiProps {
  readonly icon: TaskSectionIcon | undefined;
  readonly tones: EmojiToneOf;
  readonly openedEmoji: string | undefined;
  readonly flyouts: IconPickerEmojiFlyouts;
  readonly onEmoji: (emoji: string, opens: boolean) => void;
}

interface GridProps {
  readonly icon: TaskSectionIcon | undefined;
  readonly opened: IconPickerOpenedGlyph | undefined;
  readonly onEmoji: (emoji: string, opens: boolean) => void;
  readonly onColor: (color: TaskSectionIconColor | undefined) => void;
  readonly glyphs: IconPickerGlyphColors;
}

function startingColor(
  icon: TaskSectionIcon | undefined,
  glyph: string,
  kept: TaskSectionIconColor | undefined,
): TaskSectionIconColor | undefined {
  return icon?.kind === TASK_SECTION_ICON_KIND.GLYPH && chosenGlyph(icon, glyph)
    ? icon.color
    : kept;
}

function recentChoice(one: TaskSectionIcon, props: GridProps, stop: boolean): React.JSX.Element {
  if (one.kind === TASK_SECTION_ICON_KIND.EMOJI) {
    return (
      <IconPickerEmojiChoice
        key={one.emoji}
        emoji={one.emoji}
        label={one.emoji}
        pressed={chosenEmoji(props.icon, one.emoji)}
        stop={stop}
        onPress={() => props.onEmoji(one.emoji, false)}
      />
    );
  }

  const label = sectionGlyphWords(one.glyph);
  const open = props.opened?.group === RECENT && props.opened.glyph === one.glyph;

  return (
    <IconPickerChoice
      key={one.glyph}
      label={label}
      pressed={chosenIcon(props.icon, one)}
      stop={stop}
      face={<NamedGlyph glyph={one.glyph} color={one.color} />}
      popup
      flyout={
        open
          ? {
              label: `${label} color`,
              content: glyphColors(
                one.glyph,
                startingColor(props.icon, one.glyph, one.color),
                props.onColor,
              ),
              onClose: props.glyphs.onClose,
            }
          : undefined
      }
      onPress={() => props.glyphs.onOpen(RECENT, one.glyph)}
    />
  );
}

function GlyphPanel(props: GridProps & { recent: readonly TaskSectionIcon[] }): React.JSX.Element {
  const { icon, recent } = props;
  const holdsChosen = recent.some((one) => chosenIcon(icon, one));

  return (
    <IconPickerGlyphs
      chosen={chosenGlyphOf(icon)}
      opened={props.opened}
      colors={props.glyphs}
      before={
        recent.length === 0
          ? undefined
          : {
              holdsChosen,
              holdsAny: true,
              draw: (stop) => (
                <IconPickerGroup name={RECENT}>
                  {recent.map((one, at) =>
                    recentChoice(
                      one,
                      props,
                      stop && (holdsChosen ? chosenIcon(icon, one) : at === 0),
                    ),
                  )}
                </IconPickerGroup>
              ),
            }
      }
    />
  );
}

const EmojiPanel = memo(function EmojiPanel({
  icon,
  tones,
  openedEmoji,
  flyouts,
  onEmoji,
}: EmojiProps): React.JSX.Element {
  const emoji = useEmojiGroups();

  return (
    <IconPickerEmoji
      groups={emoji.data}
      failed={emoji.isError}
      query=""
      chosen={chosenEmojiOf(icon)}
      onEmoji={onEmoji}
      flyouts={flyouts}
      opened={openedEmoji}
      tones={tones}
    />
  );
});

function FoundPanel(props: GridProps & EmojiProps & { query: string }): React.JSX.Element {
  const emoji = useEmojiGroups();

  const glyphs = useGlyphsFound({
    query: props.query,
    chosen: chosenGlyphOf(props.icon),
    opened: props.opened,
    colors: props.glyphs,
  });

  return (
    <IconPickerEmoji
      groups={emoji.data}
      failed={emoji.isError}
      query={props.query}
      chosen={chosenEmojiOf(props.icon)}
      onEmoji={props.onEmoji}
      flyouts={props.flyouts}
      opened={props.openedEmoji}
      tones={props.tones}
      beside={{ found: glyphs.found, unloaded: glyphs.unloaded, noMatch: NO_MATCH_EITHER }}
    />
  );
}

function SectionIconPicker({
  icon,
  search,
  kept,
  toneMemory,
  onIcon,
}: {
  icon: TaskSectionIcon | undefined;
  search?: RefObject<HTMLInputElement | null> | undefined;
  kept: RecentIcons;
  toneMemory: EmojiToneMemory;
  onIcon: (icon: TaskSectionIcon | undefined) => void;
}): React.JSX.Element {
  const [tab, setTab] = useState<IconTab>(
    icon?.kind === TASK_SECTION_ICON_KIND.EMOJI ? ICON_TAB.EMOJI : ICON_TAB.ICONS,
  );

  const [query, setQuery] = useState("");
  const [recent] = useState(kept.recent);
  const [opened, setOpened] = useState<IconPickerOpenedGlyph | undefined>(undefined);
  const [openedEmoji, setOpenedEmoji] = useState<string | undefined>(undefined);
  const panelId = useId();

  const tabIds = {
    [ICON_TAB.ICONS]: useId(),
    [ICON_TAB.EMOJI]: useId(),
  } satisfies Record<IconTab, string>;

  const latest = useRef({ onIcon, opened, keep: kept.keep, keepTone: toneMemory.keep });
  latest.current = { onIcon, opened, keep: kept.keep, keepTone: toneMemory.keep };

  const tones = useMemo(() => emojiToneOf(toneMemory.kept), [toneMemory.kept]);

  const choose = useCallback((next: TaskSectionIcon) => {
    latest.current.keep(next);
    latest.current.onIcon(next);
  }, []);

  const open = useCallback((group: string, glyph: string) => {
    setOpenedEmoji(undefined);
    setOpened((was) =>
      was?.group === group && was.glyph === glyph ? undefined : { group, glyph },
    );
  }, []);

  const color = useCallback(
    (picked: TaskSectionIconColor | undefined) => {
      const glyph = latest.current.opened?.glyph;

      if (glyph !== undefined) choose(glyphIcon(glyph, picked));
    },
    [choose],
  );

  const chooseEmoji = useCallback(
    (picked: string) => choose({ kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: picked }),
    [choose],
  );

  const pressEmoji = useCallback(
    (pressed: string, opens: boolean) => {
      if (!opens) {
        chooseEmoji(pressed);

        return;
      }

      setOpened(undefined);
      setOpenedEmoji((was) => (was === pressed ? undefined : pressed));
    },
    [chooseEmoji],
  );

  const closeFlyout = useCallback(() => {
    setOpened(undefined);
    setOpenedEmoji(undefined);
  }, []);

  const flyouts = useMemo<IconPickerEmojiFlyouts>(
    () => ({
      onVariant: (emoji: string, variant: EmojiVariant) => {
        latest.current.keepTone({ emoji, tone: variant.tone });
        chooseEmoji(variant.emoji);
      },
      onClose: closeFlyout,
    }),
    [chooseEmoji, closeFlyout],
  );

  const searching = query.trim() !== "";

  const glyphs = useMemo<IconPickerGlyphColors>(
    () => ({
      chosen: (glyph) => <NamedGlyph glyph={glyph} color={startingColor(icon, glyph, undefined)} />,
      colors: (glyph) => glyphColors(glyph, startingColor(icon, glyph, undefined), color),
      onOpen: open,
      onClose: closeFlyout,
    }),
    [icon, color, open, closeFlyout],
  );

  const emojis: EmojiProps = { icon, tones, openedEmoji, flyouts, onEmoji: pressEmoji };
  const props: GridProps = { icon, opened, onEmoji: pressEmoji, onColor: color, glyphs };

  return (
    <IconPicker
      searchLabel="Search icons and emoji"
      search={search}
      query={query}
      onQuery={(next) => {
        closeFlyout();
        setQuery(next);
      }}
      bar={
        <div className="section-icon-bar flex items-center justify-between gap-control-gap">
          <ChoiceBar<IconTab>
            label="Icon kind"
            items={[
              { value: ICON_TAB.ICONS, label: "Icons" },
              { value: ICON_TAB.EMOJI, label: "Emoji" },
            ]}
            value={tab}
            onChange={(next) => {
              closeFlyout();
              setTab(next);
            }}
            look={CHOICE_BAR_LOOK.SEGMENTED}
            panels={(each) => ({ tab: tabIds[each], panel: panelId })}
          />
          {icon === undefined ? null : (
            <Button variant={BUTTON_VARIANT.SUBTLE} onClick={() => onIcon(undefined)}>
              {REMOVE_SECTION_ICON}
            </Button>
          )}
        </div>
      }
      legend={tab === ICON_TAB.ICONS ? "Icons" : "Emoji"}
      panel={{ id: panelId, labelledBy: tabIds[tab] }}
    >
      {searching ? (
        <FoundPanel {...props} {...emojis} query={query} />
      ) : tab === ICON_TAB.ICONS ? (
        <GlyphPanel {...props} recent={recent} />
      ) : (
        <EmojiPanel {...emojis} />
      )}
    </IconPicker>
  );
}

export function SectionIconWell({
  icon,
  open,
  onOpenChange,
  onIcon,
  size,
  variant,
  disabled,
  title = "Section icon",
}: {
  icon: TaskSectionIcon | undefined;
  open: boolean;
  onOpenChange: (open: boolean, away: boolean) => void;
  onIcon: (icon: TaskSectionIcon | undefined) => void;
  size?: ButtonSize | undefined;
  variant?: ButtonVariant | undefined;
  disabled?: boolean | undefined;
  title?: string | undefined;
}): React.JSX.Element {
  const search = useRef<HTMLInputElement | null>(null);
  const kept = useRecentIcons();
  const toneMemory = useToneMemory();
  const label = icon === undefined ? "Add icon" : "Change icon";

  return (
    <PopoverIconButton
      icon={sectionGlyph(icon) ?? <SmilePlusIcon className="text-muted-foreground" />}
      label={label}
      title={title}
      open={open}
      onOpenChange={onOpenChange}
      size={size ?? BUTTON_SIZE.CONTROL}
      variant={variant}
      disabled={disabled}
      initialFocus={search}
    >
      <SectionIconPicker
        icon={icon}
        search={search}
        kept={kept}
        toneMemory={toneMemory}
        onIcon={(next) => {
          onIcon(next);
          onOpenChange(false, false);
        }}
      />
    </PopoverIconButton>
  );
}
