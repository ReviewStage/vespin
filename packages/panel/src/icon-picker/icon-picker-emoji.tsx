import {
  EMOJI_CATEGORY,
  type EmojiCategory,
  type EmojiChoice,
  type EmojiGroup,
  type EmojiToneOf,
  type EmojiVariant,
  emojiGroups,
  emojiInKeptTone,
  emojiVariants,
  findEmoji,
  wearsEmoji,
  withTypedTone,
} from "@repo/features/emoji-model";
import { emojiSchema } from "@repo/features/emoji-wire";
import { loadingWords, noMatchWords } from "@repo/features/words";
import {
  IconPickerCategories,
  type IconPickerCategory,
  IconPickerChoice,
  IconPickerColors,
  type IconPickerFlyout,
  IconPickerGroup,
  NOTE_LINE_LOOK,
  NoteLine,
  useIconPickerFrame,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { queryOptions, type UseQueryResult, useQuery } from "@tanstack/react-query";
import { Schema } from "effect";
import { memo, type ReactNode, useRef } from "react";
import { createPortal } from "react-dom";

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

const NO_TONES: EmojiToneOf = new Map();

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

type EmojiOne = Pick<EmojiChoice, "emoji" | "name" | "tones">;

export interface IconPickerEmojiBeside {
  readonly found: ((stop: boolean) => ReactNode) | undefined;
  readonly unloaded: string | undefined;
  readonly noMatch: string;
}

export interface IconPickerEmojiFlyouts {
  readonly chosen?: ((emoji: string) => ReactNode) | undefined;
  readonly colors?: ((emoji: string, worn: string | undefined) => ReactNode) | undefined;
  readonly onVariant: (emoji: string, variant: EmojiVariant) => void;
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

type OnEmoji = (emoji: string, opens: boolean, group: string | undefined) => void;

interface EmojiPress {
  readonly onEmoji: OnEmoji;
  readonly flyouts: IconPickerEmojiFlyouts | undefined;
  readonly opened: string | undefined;
  readonly openedIn: string | undefined;
  readonly variant: string | undefined;
  readonly tones: EmojiToneOf;
}

function emojiFlyout(
  one: EmojiOne,
  worn: string | undefined,
  drawn: string,
  flyouts: IconPickerEmojiFlyouts,
): IconPickerFlyout {
  const variants = emojiVariants(one);

  return {
    label: `${one.name} ${flyouts.colors === undefined ? "skin tone" : "color"}`,
    lead:
      variants.length === 0 ? undefined : (
        <IconPickerColors
          colors={variants.map((each) => ({ value: each, label: each.name }))}
          starts={variants.find((each) => each.emoji === drawn)}
          face={(each) => (each === undefined ? null : <EmojiFace emoji={each.emoji} />)}
          onColor={(each) => {
            if (each !== undefined) flyouts.onVariant(one.emoji, each);
          }}
        />
      ),
    content: flyouts.colors?.(drawn, worn),
    onClose: flyouts.onClose,
  };
}

const EmojiCell = memo(function EmojiCell({
  one,
  group,
  worn,
  kept,
  stop,
  open,
  variant,
  onEmoji,
  flyouts,
}: {
  one: EmojiOne;
  group: string | undefined;
  worn: string | undefined;
  kept: string;
  stop: boolean;
  open: boolean;
  variant: string | undefined;
  onEmoji: OnEmoji;
  flyouts: IconPickerEmojiFlyouts | undefined;
}): React.JSX.Element {
  const pressed = worn !== undefined;

  if (flyouts === undefined || (flyouts.colors === undefined && one.tones === undefined)) {
    return (
      <IconPickerEmojiChoice
        emoji={one.emoji}
        label={one.name}
        pressed={pressed}
        stop={stop}
        onPress={() => onEmoji(one.emoji, false, group)}
      />
    );
  }

  return (
    <IconPickerChoice
      label={one.name}
      pressed={pressed}
      stop={stop}
      face={
        worn === undefined || flyouts.chosen === undefined ? (
          <EmojiFace emoji={worn ?? kept} />
        ) : (
          flyouts.chosen(worn)
        )
      }
      popup
      flyout={open ? emojiFlyout(one, worn, variant ?? worn ?? kept, flyouts) : undefined}
      onPress={() => onEmoji(one.emoji, true, group)}
    />
  );
});

function emojiCell(
  one: EmojiOne,
  chosen: string | undefined,
  stop: boolean,
  press: EmojiPress,
  group?: string,
): React.JSX.Element {
  const open =
    one.emoji === press.opened && (press.openedIn === undefined || press.openedIn === group);

  return (
    <EmojiCell
      key={one.emoji}
      one={one}
      group={group}
      worn={wearsEmoji(one, chosen) ? chosen : undefined}
      kept={emojiInKeptTone(one, press.tones)}
      stop={stop}
      open={open}
      variant={open ? press.variant : undefined}
      onEmoji={press.onEmoji}
      flyouts={press.flyouts}
    />
  );
}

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
  const stop = all.find((one) => wearsEmoji(one, chosen)) ?? all[0];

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
          {group.emojis.map((one) => emojiCell(one, chosen, one === stop, press, group.name))}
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

  const listed = loaded.groups
    ?.flatMap((group) => group.emojis)
    .find((one) => (press.flyouts === undefined ? one.emoji === typed : wearsEmoji(one, typed)));

  const typedOne: readonly EmojiOne[] = isOneEmoji(typed)
    ? [listed ?? { emoji: typed, name: typed }]
    : [];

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

  const choice = (one: EmojiOne, stop: boolean) => emojiCell(one, chosen, stop, press);

  return (
    <>
      {firstEmoji ? (
        <IconPickerGroup name={TYPED_EMOJI}>
          {typedOne.map((one) =>
            emojiCell(one, chosen, true, {
              ...press,
              tones: withTypedTone(one, typed, press.tones),
            }),
          )}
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
  flyouts,
  opened,
  openedIn,
  variant,
  tones = NO_TONES,
  lead,
}: {
  groups: readonly EmojiGroup[] | undefined;
  failed: boolean;
  query: string;
  chosen: string | undefined;
  onEmoji: OnEmoji;
  beside?: IconPickerEmojiBeside | undefined;
  flyouts?: IconPickerEmojiFlyouts | undefined;
  opened?: string | undefined;
  openedIn?: string | undefined;
  variant?: string | undefined;
  tones?: EmojiToneOf | undefined;
  lead?: EmojiGroup | undefined;
}): React.JSX.Element {
  const loaded = { groups, failed };
  const press = { onEmoji, flyouts, opened, openedIn, variant, tones };

  if (query.trim() === "") {
    return <EmojiGroups loaded={loaded} lead={lead} chosen={chosen} press={press} />;
  }

  return <FoundEmoji loaded={loaded} query={query} chosen={chosen} press={press} beside={beside} />;
});
