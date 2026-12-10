import {
  EMOJI_CATEGORY,
  type EmojiCategory,
  type EmojiGroup,
  emojiGroups,
  findEmoji,
} from "@repo/features/emoji-model";
import { emojiSchema } from "@repo/features/emoji-wire";
import { loadingWords, noMatchWords } from "@repo/features/words";
import { queryOptions, type UseQueryResult, useQuery } from "@tanstack/react-query";
import { Schema } from "effect";
import { memo, type ReactNode, useRef } from "react";
import { createPortal } from "react-dom";
import { GLYPH } from "../../icons/glyph-registry.js";
import { NOTE_LINE_LOOK, NoteLine } from "../note-line/note-line.js";
import { IconPickerChoice, IconPickerGroup } from "./icon-picker.js";
import { IconPickerCategories, type IconPickerCategory } from "./icon-picker-categories.js";
import { useIconPickerFrame } from "./icon-picker-frame.js";

const EMOJI_KEY = ["icon-picker-emoji"] as const;

const EMOJI_FAILED = "The emoji could not be loaded.";

const EMOJI_READING = loadingWords("emoji");

const NO_EMOJI_MATCH = noMatchWords({ one: "emoji", many: "emoji" });

const TYPED_EMOJI = "Emoji";

const MORE_EMOJI = "More emoji";

const CATEGORY_GLYPH = {
  [EMOJI_CATEGORY.SMILEYS_PEOPLE]: GLYPH.EMOJI_SMILEYS_PEOPLE,
  [EMOJI_CATEGORY.NATURE]: GLYPH.EMOJI_NATURE,
  [EMOJI_CATEGORY.FOOD]: GLYPH.EMOJI_FOOD,
  [EMOJI_CATEGORY.TRAVEL]: GLYPH.EMOJI_TRAVEL,
  [EMOJI_CATEGORY.ACTIVITIES]: GLYPH.EMOJI_ACTIVITIES,
  [EMOJI_CATEGORY.OBJECTS]: GLYPH.EMOJI_OBJECTS,
  [EMOJI_CATEGORY.SYMBOLS]: GLYPH.EMOJI_SYMBOLS,
  [EMOJI_CATEGORY.FLAGS]: GLYPH.EMOJI_FLAGS,
} as const satisfies Record<EmojiCategory, React.ComponentType>;

function categoryOf(group: EmojiGroup): IconPickerCategory {
  return {
    name: group.name,
    glyph: group.category === undefined ? GLYPH.EMOJI_LEAD : CATEGORY_GLYPH[group.category],
  };
}

const isOneEmoji = Schema.is(emojiSchema);

const emojiQuery = queryOptions({
  queryKey: EMOJI_KEY,
  queryFn: (): Promise<EmojiGroup[]> =>
    import("@repo/features/emoji-data").then(
      (module) => emojiGroups(module.EMOJI_DATA),
      () => Promise.reject(new Error(EMOJI_FAILED)),
    ),
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: Number.POSITIVE_INFINITY,
  retry: false,
});

interface EmojiOne {
  readonly emoji: string;
  readonly name: string;
}

export interface IconPickerEmojiBeside {
  readonly found: ((stop: boolean) => ReactNode) | undefined;
  readonly unloaded: string | undefined;
  readonly noMatch: string;
}

export interface IconPickerEmojiColors {
  readonly chosen: (emoji: string) => ReactNode;
  readonly colors: (emoji: string) => ReactNode;
  readonly onClose: () => void;
}

export function useEmojiGroups(): UseQueryResult<EmojiGroup[]> {
  return useQuery(emojiQuery);
}

function EmojiFace({ emoji }: { emoji: string }): React.JSX.Element {
  return <span className="ui-icon-picker-emoji font-emoji text-foreground">{emoji}</span>;
}

export function IconPickerEmojiChoice({
  emoji,
  label,
  pressed,
  stop,
  onPress,
}: {
  emoji: string;
  label: string;
  pressed: boolean;
  stop: boolean;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <IconPickerChoice
      label={label}
      pressed={pressed}
      stop={stop}
      face={<EmojiFace emoji={emoji} />}
      onPress={onPress}
    />
  );
}

interface EmojiPress {
  readonly onEmoji: (emoji: string) => void;
  readonly colors: IconPickerEmojiColors | undefined;
  readonly opened: string | undefined;
}

const EmojiCell = memo(function EmojiCell({
  emoji,
  label,
  pressed,
  stop,
  open,
  onEmoji,
  colors,
}: {
  emoji: string;
  label: string;
  pressed: boolean;
  stop: boolean;
  open: boolean;
  onEmoji: (emoji: string) => void;
  colors: IconPickerEmojiColors | undefined;
}): React.JSX.Element {
  if (colors === undefined) {
    return (
      <IconPickerEmojiChoice
        emoji={emoji}
        label={label}
        pressed={pressed}
        stop={stop}
        onPress={() => onEmoji(emoji)}
      />
    );
  }

  return (
    <IconPickerChoice
      label={label}
      pressed={pressed}
      stop={stop}
      face={pressed ? colors.chosen(emoji) : <EmojiFace emoji={emoji} />}
      popup
      flyout={
        open
          ? { label: `${label} color`, content: colors.colors(emoji), onClose: colors.onClose }
          : undefined
      }
      onPress={() => onEmoji(emoji)}
    />
  );
});

interface EmojiLoaded {
  readonly groups: readonly EmojiGroup[] | undefined;
  readonly failed: boolean;
}

function emojiNote({ groups, failed }: EmojiLoaded): string {
  if (failed) return EMOJI_FAILED;

  return groups === undefined ? EMOJI_READING : NO_EMOJI_MATCH;
}

function EmojiGroups({
  loaded,
  lead,
  chosen,
  press,
}: {
  loaded: EmojiLoaded;
  lead: EmojiGroup | undefined;
  chosen: string | undefined;
  press: EmojiPress;
}): React.JSX.Element {
  const loadedGroups = loaded.groups ?? [];
  const groups = lead === undefined ? loadedGroups : [lead, ...loadedGroups];

  const note =
    loadedGroups.length === 0 ? (
      <NoteLine look={NOTE_LINE_LOOK.LIST}>{emojiNote(loaded)}</NoteLine>
    ) : null;

  const all = groups.flatMap((group) => group.emojis);
  const stop = all.find((one) => one.emoji === chosen) ?? all[0];

  const boxes = useRef<(HTMLElement | null)[]>([]);
  boxes.current.length = groups.length;
  const frame = useIconPickerFrame();

  const bar =
    frame.band === null || frame.scroller === null || loadedGroups.length === 0
      ? null
      : createPortal(
          <IconPickerCategories
            categories={groups.map(categoryOf)}
            groups={boxes}
            scroller={frame.scroller}
          />,
          frame.band,
        );

  return (
    <>
      {bar}
      {groups.map((group, at) => (
        <IconPickerGroup
          key={group.name}
          name={group.name}
          ref={(box) => {
            boxes.current[at] = box;
          }}
        >
          {group.emojis.map((one) => (
            <EmojiCell
              key={one.emoji}
              emoji={one.emoji}
              label={one.name}
              pressed={one.emoji === chosen}
              stop={one === stop}
              open={one.emoji === press.opened}
              onEmoji={press.onEmoji}
              colors={press.colors}
            />
          ))}
        </IconPickerGroup>
      ))}
      {note}
    </>
  );
}

function FoundEmoji({
  loaded,
  query,
  chosen,
  press,
  beside,
}: {
  loaded: EmojiLoaded;
  query: string;
  chosen: string | undefined;
  press: EmojiPress;
  beside: IconPickerEmojiBeside | undefined;
}): React.JSX.Element {
  const typed = query.trim();
  const typedOne: readonly EmojiOne[] = isOneEmoji(typed) ? [{ emoji: typed, name: typed }] : [];
  const found = loaded.groups === undefined ? [] : findEmoji(loaded.groups, query);
  const named = found.filter((one) => one.emoji !== typed);
  const besideFound = beside?.found;

  if (besideFound === undefined && typedOne.length === 0 && named.length === 0) {
    const words =
      beside?.unloaded ??
      (loaded.groups === undefined ? emojiNote(loaded) : (beside?.noMatch ?? NO_EMOJI_MATCH));

    return <NoteLine look={NOTE_LINE_LOOK.LIST}>{words}</NoteLine>;
  }

  const firstEmoji = typedOne.length > 0;

  const choice = (one: EmojiOne, stop: boolean) => (
    <EmojiCell
      key={one.emoji}
      emoji={one.emoji}
      label={one.name}
      pressed={one.emoji === chosen}
      stop={stop}
      open={one.emoji === press.opened}
      onEmoji={press.onEmoji}
      colors={press.colors}
    />
  );

  return (
    <>
      {firstEmoji ? (
        <IconPickerGroup name={TYPED_EMOJI}>
          {typedOne.map((one) => choice(one, true))}
        </IconPickerGroup>
      ) : null}
      {besideFound?.(!firstEmoji)}
      {named.length === 0 ? null : (
        <IconPickerGroup name={firstEmoji ? MORE_EMOJI : TYPED_EMOJI}>
          {named.map((one, at) =>
            choice(one, !firstEmoji && besideFound === undefined && at === 0),
          )}
        </IconPickerGroup>
      )}
    </>
  );
}

export const IconPickerEmoji = memo(function IconPickerEmoji({
  groups,
  failed,
  query,
  chosen,
  onEmoji,
  beside,
  colors,
  opened,
  lead,
}: {
  groups: readonly EmojiGroup[] | undefined;
  failed: boolean;
  query: string;
  chosen: string | undefined;
  onEmoji: (emoji: string) => void;
  beside?: IconPickerEmojiBeside | undefined;
  colors?: IconPickerEmojiColors | undefined;
  opened?: string | undefined;
  lead?: EmojiGroup | undefined;
}): React.JSX.Element {
  const loaded = { groups, failed };
  const press = { onEmoji, colors, opened };

  if (query.trim() === "") {
    return <EmojiGroups loaded={loaded} lead={lead} chosen={chosen} press={press} />;
  }

  return <FoundEmoji loaded={loaded} query={query} chosen={chosen} press={press} beside={beside} />;
});
