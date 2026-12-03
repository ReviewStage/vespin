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
  IconPickerEmoji,
  IconPickerEmojiChoice,
  type IconPickerGlyphColors,
  IconPickerGlyphs,
  IconPickerGroup,
  type IconPickerOpenedGlyph,
  NamedGlyph,
  PopoverIconButton,
  useEmojiGroups,
  useGlyphsFound,
} from "@repo/ui";
import { drawnDark } from "@repo/ui/appearance";
import { SmilePlusIcon } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { Schema } from "effect";
import { memo, type RefObject, useCallback, useId, useMemo, useRef, useState } from "react";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { keptKey, useKeptLeaving } from "../use-kept.js";
import { useAccountChoice } from "../view-choices.js";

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

function iconLabel(icon: TaskSectionIcon): string {
  return icon.kind === TASK_SECTION_ICON_KIND.EMOJI ? icon.emoji : sectionGlyphWords(icon.glyph);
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

interface GridProps {
  readonly icon: TaskSectionIcon | undefined;
  readonly opened: IconPickerOpenedGlyph | undefined;
  readonly onEmoji: (emoji: string) => void;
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
        onPress={() => props.onEmoji(one.emoji)}
      />
    );
  }

  const label = iconLabel(one);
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
  onEmoji,
}: {
  icon: TaskSectionIcon | undefined;
  onEmoji: (emoji: string) => void;
}): React.JSX.Element {
  const emoji = useEmojiGroups();

  return (
    <IconPickerEmoji
      groups={emoji.data}
      failed={emoji.isError}
      query=""
      chosen={chosenEmojiOf(icon)}
      onEmoji={onEmoji}
    />
  );
});

function FoundPanel(props: GridProps & { query: string }): React.JSX.Element {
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
      beside={{ found: glyphs.found, unloaded: glyphs.unloaded, noMatch: NO_MATCH_EITHER }}
    />
  );
}

function SectionIconPicker({
  icon,
  search,
  kept,
  onIcon,
}: {
  icon: TaskSectionIcon | undefined;
  search?: RefObject<HTMLInputElement | null> | undefined;
  kept: RecentIcons;
  onIcon: (icon: TaskSectionIcon | undefined) => void;
}): React.JSX.Element {
  const [tab, setTab] = useState<IconTab>(
    icon?.kind === TASK_SECTION_ICON_KIND.EMOJI ? ICON_TAB.EMOJI : ICON_TAB.ICONS,
  );

  const [query, setQuery] = useState("");
  const [recent] = useState(kept.recent);
  const [opened, setOpened] = useState<IconPickerOpenedGlyph | undefined>(undefined);
  const panelId = useId();

  const tabIds = {
    [ICON_TAB.ICONS]: useId(),
    [ICON_TAB.EMOJI]: useId(),
  } satisfies Record<IconTab, string>;

  const latest = useRef({ onIcon, opened, keep: kept.keep });
  latest.current = { onIcon, opened, keep: kept.keep };

  const choose = useCallback((next: TaskSectionIcon) => {
    latest.current.keep(next);
    latest.current.onIcon(next);
  }, []);

  const open = useCallback((group: string, glyph: string) => {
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

  const emoji = useCallback(
    (picked: string) => choose({ kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: picked }),
    [choose],
  );

  const closeColors = useCallback(() => setOpened(undefined), []);

  const searching = query.trim() !== "";

  const glyphs = useMemo<IconPickerGlyphColors>(
    () => ({
      chosen: (glyph) => <NamedGlyph glyph={glyph} color={startingColor(icon, glyph, undefined)} />,
      colors: (glyph) => glyphColors(glyph, startingColor(icon, glyph, undefined), color),
      onOpen: open,
      onClose: closeColors,
    }),
    [icon, color, open, closeColors],
  );

  const props: GridProps = { icon, opened, onEmoji: emoji, onColor: color, glyphs };

  return (
    <ReplayUnmask>
      <IconPicker
        searchLabel="Search icons and emoji"
        search={search}
        query={query}
        onQuery={(next) => {
          setOpened(undefined);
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
                setOpened(undefined);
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
          <FoundPanel {...props} query={query} />
        ) : tab === ICON_TAB.ICONS ? (
          <GlyphPanel {...props} recent={recent} />
        ) : (
          <EmojiPanel icon={icon} onEmoji={emoji} />
        )}
      </IconPicker>
    </ReplayUnmask>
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
        onIcon={(next) => {
          onIcon(next);
          onOpenChange(false, false);
        }}
      />
    </PopoverIconButton>
  );
}
