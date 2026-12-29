import {
  type EmojiToneMemory,
  type EmojiToneOf,
  type EmojiVariant,
  emojiToneOf,
} from "@repo/features/emoji-model";
import { emojiPresentation } from "@repo/features/emoji-wire";
import {
  glyphManagerFace,
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  MANAGER_FACE_COLOR_NAME,
  MANAGER_FACE_PICK_COLORS,
  type ManagerFaceColor,
  type ManagerFace as ManagerFaceValue,
  managerFaceName,
} from "@repo/features/manager-face";
import { noMatchWords } from "@repo/features/words";
import {
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  ICON_PICKER_HEIGHT,
  IconPicker,
  IconPickerChoice,
  type IconPickerColor,
  IconPickerColors,
  IconPickerGroup,
  type IconPickerHeight,
  POPOVER_ICON_BUTTON_LOOK,
  PopoverIconButton,
} from "@repo/ui";
import { SmilePlusIcon } from "@repo/ui/icons";
import { type RefObject, useCallback, useId, useMemo, useRef, useState } from "react";
import {
  IconPickerEmoji,
  type IconPickerEmojiFlyouts,
  useEmojiGroups,
} from "../icon-picker/icon-picker-emoji.js";
import {
  type IconPickerGlyphColors,
  IconPickerGlyphs,
  type IconPickerOpenedGlyph,
  useGlyphsFound,
} from "../icon-picker/icon-picker-glyphs.js";
import { MANAGER_FACE_SIZE, ManagerFace } from "./manager-face.js";

const FACE_KIND = {
  EMOJI: "emoji",
  ICONS: "icons",
} as const;

type FaceKind = (typeof FACE_KIND)[keyof typeof FACE_KIND];

const OPENED_IN = {
  RECENT: "recent",
  EMOJI: "emoji",
} as const;

type OpenedIn = (typeof OPENED_IN)[keyof typeof OPENED_IN];

interface Opened {
  readonly group: OpenedIn;
  readonly kind: FaceKind;
  readonly choice: string;
  readonly variant?: string | undefined;
}

interface FaceChoice {
  readonly kind: FaceKind;
  readonly name: string;
}

function choiceOf(face: ManagerFaceValue): FaceChoice | undefined {
  if (face.emoji !== undefined)
    return { kind: FACE_KIND.EMOJI, name: emojiPresentation(face.emoji) };

  if (face.glyph !== undefined) return { kind: FACE_KIND.ICONS, name: face.glyph };

  return undefined;
}

const ASKED_COLORS: readonly IconPickerColor<ManagerFaceColor>[] = [
  MANAGER_FACE_COLOR.GRAY,
  ...MANAGER_FACE_PICK_COLORS.filter((color) => color !== MANAGER_FACE_COLOR.GRAY),
].map((value) => ({ value, label: MANAGER_FACE_COLOR_NAME[value] }));

const RECENT_MOST = 10;

const SEARCH_FACES = "Search icons and emoji";

const FACE_KIND_LABEL = "Face kind";
const EMOJI_LABEL = "Emoji";
const ICONS_LABEL = "Icons";

const FACE_KIND_NAME = {
  [FACE_KIND.EMOJI]: EMOJI_LABEL,
  [FACE_KIND.ICONS]: ICONS_LABEL,
} as const satisfies Record<FaceKind, string>;

const RECENT_LABEL = "Recent";

const NO_FACE_MATCHES = noMatchWords({
  one: "icon or emoji",
  many: "icons or emoji",
});

const MANAGER_FACE = "Manager face";

export interface ManagerFaceRecent {
  readonly read: () => readonly ManagerFaceValue[];
  readonly write: (faces: readonly ManagerFaceValue[]) => void;
}

function sameChoice(one: ManagerFaceValue, other: ManagerFaceValue): boolean {
  const mine = choiceOf(one);
  const theirs = choiceOf(other);

  return mine !== undefined && mine.kind === theirs?.kind && mine.name === theirs.name;
}

export function recentFaces(
  recent: readonly ManagerFaceValue[],
  picked: ManagerFaceValue,
): ManagerFaceValue[] {
  return [picked, ...recent.filter((one) => !sameChoice(one, picked))].slice(0, RECENT_MOST);
}

function sameEmoji(standing: string | undefined, emoji: string): standing is string {
  return standing !== undefined && emojiPresentation(standing) === emojiPresentation(emoji);
}

function chosenEmoji(face: ManagerFaceValue | undefined): string | undefined {
  return face?.emoji === undefined ? undefined : emojiPresentation(face.emoji);
}

function emojiFace(standing: ManagerFaceValue | undefined, emoji: string): ManagerFaceValue {
  return {
    character: standing?.character ?? MANAGER_FACE_CHARACTER.GHOST,
    color: sameEmoji(standing?.emoji, emoji) ? standing.color : MANAGER_FACE_COLOR.GRAY,
    emoji: emojiPresentation(emoji),
  };
}

function glyphFace(standing: ManagerFaceValue | undefined, glyph: string): ManagerFaceValue {
  return glyphManagerFace(
    standing,
    glyph,
    standing?.glyph === glyph ? standing.color : MANAGER_FACE_COLOR.GRAY,
  );
}

function faceColors(
  face: ManagerFaceValue,
  onPick: (face: ManagerFaceValue) => void,
): React.JSX.Element {
  return (
    <IconPickerColors
      colors={ASKED_COLORS}
      starts={face.color}
      face={(color) => <ManagerFace face={{ ...face, color }} size={MANAGER_FACE_SIZE.ROW} />}
      onColor={(color) => onPick({ ...face, color })}
    />
  );
}

interface GridProps {
  readonly face: ManagerFaceValue | undefined;
  readonly opened: Opened | undefined;
  readonly onOpen: (opened: Opened) => void;
  readonly onPick: (face: ManagerFaceValue) => void;
  readonly onClose: () => void;
  readonly glyphOpened: IconPickerOpenedGlyph | undefined;
  readonly glyphs: IconPickerGlyphColors;
}

function RecentCell({
  face,
  choice: { kind, name: choice },
  pressed,
  stop,
  props,
}: {
  face: ManagerFaceValue;
  choice: FaceChoice;
  pressed: boolean;
  stop: boolean;
  props: GridProps;
}): React.JSX.Element {
  const { opened } = props;
  const label = managerFaceName(face);

  const open =
    opened?.group === OPENED_IN.RECENT && opened.kind === kind && opened.choice === choice;

  return (
    <IconPickerChoice
      label={label}
      pressed={pressed}
      stop={stop}
      face={<ManagerFace face={face} size={MANAGER_FACE_SIZE.ROW} />}
      popup
      flyout={
        open
          ? {
              label: `${label} color`,
              content: faceColors(face, props.onPick),
              onClose: props.onClose,
            }
          : undefined
      }
      onPress={() => props.onOpen({ group: OPENED_IN.RECENT, kind, choice })}
    />
  );
}

function IconFaces(props: GridProps & { recent: readonly ManagerFaceValue[] }): React.JSX.Element {
  const { face } = props;

  const recent = props.recent.flatMap((one) => {
    const choice = choiceOf(one);

    return choice === undefined ? [] : [{ one, choice }];
  });

  const chosenAt = face === undefined ? -1 : recent.findIndex(({ one }) => sameChoice(face, one));

  const stopAt = Math.max(chosenAt, 0);

  return (
    <IconPickerGlyphs
      chosen={face?.glyph}
      opened={props.glyphOpened}
      colors={props.glyphs}
      before={
        recent.length === 0
          ? undefined
          : {
              holdsChosen: chosenAt !== -1,
              holdsAny: true,
              draw: (stop) => (
                <IconPickerGroup name={RECENT_LABEL}>
                  {recent.map(({ one, choice }, at) => (
                    <RecentCell
                      key={`${choice.kind} ${choice.name}`}
                      face={at === chosenAt && face !== undefined ? face : one}
                      choice={choice}
                      pressed={at === chosenAt}
                      stop={stop && at === stopAt}
                      props={props}
                    />
                  ))}
                </IconPickerGroup>
              ),
            }
      }
    />
  );
}

function openedEmoji(opened: Opened | undefined): string | undefined {
  return opened?.group === OPENED_IN.EMOJI ? opened.choice : undefined;
}

function openedVariant(opened: Opened | undefined): string | undefined {
  return opened?.group === OPENED_IN.EMOJI ? opened.variant : undefined;
}

function EmojiFaces({
  face,
  tones,
  opened,
  flyouts,
  onEmoji,
}: {
  face: ManagerFaceValue | undefined;
  tones: EmojiToneOf;
  opened: Opened | undefined;
  flyouts: IconPickerEmojiFlyouts;
  onEmoji: (emoji: string) => void;
}): React.JSX.Element {
  const emoji = useEmojiGroups();

  return (
    <IconPickerEmoji
      groups={emoji.data}
      failed={emoji.isError}
      query=""
      chosen={chosenEmoji(face)}
      onEmoji={onEmoji}
      flyouts={flyouts}
      opened={openedEmoji(opened)}
      variant={openedVariant(opened)}
      tones={tones}
    />
  );
}

function FoundFaces(
  props: GridProps & {
    query: string;
    tones: EmojiToneOf;
    flyouts: IconPickerEmojiFlyouts;
    onEmoji: (emoji: string) => void;
  },
): React.JSX.Element {
  const emoji = useEmojiGroups();

  const glyphs = useGlyphsFound({
    query: props.query,
    chosen: props.face?.glyph,
    opened: props.glyphOpened,
    colors: props.glyphs,
  });

  return (
    <IconPickerEmoji
      groups={emoji.data}
      failed={emoji.isError}
      query={props.query}
      chosen={chosenEmoji(props.face)}
      onEmoji={props.onEmoji}
      flyouts={props.flyouts}
      opened={openedEmoji(props.opened)}
      variant={openedVariant(props.opened)}
      tones={props.tones}
      beside={{
        found: glyphs.found,
        unloaded: glyphs.unloaded,
        noMatch: NO_FACE_MATCHES,
      }}
    />
  );
}

export function ManagerFacePicker({
  face,
  recent: kept,
  toneMemory,
  search,
  height = ICON_PICKER_HEIGHT.FIXED,
  onChange,
}: {
  face: ManagerFaceValue | undefined;
  recent: ManagerFaceRecent;
  toneMemory: EmojiToneMemory;
  search?: RefObject<HTMLInputElement | null> | undefined;
  height?: IconPickerHeight | undefined;
  onChange: (next: ManagerFaceValue) => void;
}): React.JSX.Element {
  const [kind, setKind] = useState<FaceKind>(
    (face === undefined ? undefined : choiceOf(face)?.kind) ?? FACE_KIND.EMOJI,
  );

  const [query, setQuery] = useState("");
  const [recent] = useState(() => kept.read());
  const [opened, setOpened] = useState<Opened | undefined>(undefined);
  const [glyphOpened, setGlyphOpened] = useState<IconPickerOpenedGlyph | undefined>(undefined);
  const panelId = useId();

  const tabIds = {
    [FACE_KIND.EMOJI]: useId(),
    [FACE_KIND.ICONS]: useId(),
  } satisfies Record<FaceKind, string>;

  const latest = useRef({ kept, toneMemory, onChange });
  latest.current = { kept, toneMemory, onChange };

  const tones = useMemo(() => emojiToneOf(toneMemory.kept), [toneMemory.kept]);

  const pick = useCallback((next: ManagerFaceValue) => {
    const owner = latest.current;

    owner.kept.write(recentFaces(owner.kept.read(), next));
    setOpened(undefined);
    setGlyphOpened(undefined);
    owner.onChange(next);
  }, []);

  const open = useCallback((next: Opened) => {
    setGlyphOpened(undefined);
    setOpened((was) =>
      was?.group === next.group && was.kind === next.kind && was.choice === next.choice
        ? undefined
        : next,
    );
  }, []);

  const openGlyph = useCallback((group: string, glyph: string) => {
    setOpened(undefined);
    setGlyphOpened((was) =>
      was?.group === group && was.glyph === glyph ? undefined : { group, glyph },
    );
  }, []);

  const close = useCallback(() => {
    setOpened(undefined);
    setGlyphOpened(undefined);
  }, []);

  const openEmoji = useCallback(
    (emoji: string) => open({ group: OPENED_IN.EMOJI, kind: FACE_KIND.EMOJI, choice: emoji }),
    [open],
  );

  const pickVariant = useCallback((emoji: string, variant: EmojiVariant) => {
    setOpened((was) => (was === undefined ? undefined : { ...was, variant: variant.emoji }));
    latest.current.toneMemory.keep({ emoji, tone: variant.tone });
  }, []);

  const emojiFlyouts = useMemo<IconPickerEmojiFlyouts>(
    () => ({
      chosen: (emoji) => <ManagerFace face={emojiFace(face, emoji)} size={MANAGER_FACE_SIZE.ROW} />,
      colors: (emoji, worn) => faceColors({ ...emojiFace(face, worn ?? emoji), emoji }, pick),
      onVariant: pickVariant,
      onClose: close,
    }),
    [face, pick, pickVariant, close],
  );

  const glyphs = useMemo<IconPickerGlyphColors>(
    () => ({
      chosen: (glyph) => <ManagerFace face={glyphFace(face, glyph)} size={MANAGER_FACE_SIZE.ROW} />,
      colors: (glyph) => faceColors(glyphFace(face, glyph), pick),
      onOpen: openGlyph,
      onClose: close,
    }),
    [face, pick, openGlyph, close],
  );

  const props: GridProps = {
    face,
    opened,
    onOpen: open,
    onPick: pick,
    onClose: close,
    glyphOpened,
    glyphs,
  };

  return (
    <IconPicker
      searchLabel={SEARCH_FACES}
      search={search}
      query={query}
      onQuery={(next) => {
        close();
        setQuery(next);
      }}
      bar={
        <ChoiceBar<FaceKind>
          label={FACE_KIND_LABEL}
          items={Object.values(FACE_KIND).map((value) => ({
            value,
            label: FACE_KIND_NAME[value],
          }))}
          value={kind}
          onChange={(next) => {
            close();
            setKind(next);
          }}
          look={CHOICE_BAR_LOOK.SEGMENTED}
          size={height === ICON_PICKER_HEIGHT.HUG ? CHOICE_BAR_SIZE.COMPACT : undefined}
          panels={(each) => ({ tab: tabIds[each], panel: panelId })}
        />
      }
      legend={FACE_KIND_NAME[kind]}
      panel={{ id: panelId, labelledBy: tabIds[kind] }}
      height={height}
    >
      {query.trim() !== "" ? (
        <FoundFaces
          {...props}
          query={query}
          tones={tones}
          flyouts={emojiFlyouts}
          onEmoji={openEmoji}
        />
      ) : kind === FACE_KIND.ICONS ? (
        <IconFaces {...props} recent={recent} />
      ) : (
        <EmojiFaces
          face={face}
          tones={tones}
          opened={opened}
          flyouts={emojiFlyouts}
          onEmoji={openEmoji}
        />
      )}
    </IconPicker>
  );
}

export function ManagerFaceWell({
  face,
  recent,
  toneMemory,
  open,
  onOpenChange,
  onChange,
  disabled,
  finalFocus,
  ref,
}: {
  face: ManagerFaceValue | undefined;
  recent: ManagerFaceRecent;
  toneMemory: EmojiToneMemory;
  open: boolean;
  onOpenChange: (open: boolean, away: boolean) => void;
  onChange: (next: ManagerFaceValue) => void;
  disabled?: boolean | undefined;
  finalFocus?: (() => HTMLElement | null | undefined) | undefined;
  ref?: RefObject<HTMLButtonElement | null> | undefined;
}): React.JSX.Element {
  const search = useRef<HTMLInputElement | null>(null);

  return (
    <PopoverIconButton
      icon={
        face === undefined ? (
          <SmilePlusIcon className="size-manager-face-profile text-muted-foreground" />
        ) : (
          <ManagerFace face={face} size={MANAGER_FACE_SIZE.PROFILE} />
        )
      }
      label={face === undefined ? "Pick face" : `Change face, ${managerFaceName(face)}`}
      title={MANAGER_FACE}
      open={open}
      onOpenChange={onOpenChange}
      look={POPOVER_ICON_BUTTON_LOOK.PORTRAIT}
      disabled={disabled}
      initialFocus={search}
      finalFocus={finalFocus}
      ref={ref}
    >
      <ManagerFacePicker
        face={face}
        recent={recent}
        toneMemory={toneMemory}
        search={search}
        onChange={(next) => {
          onChange(next);
          onOpenChange(false, false);
        }}
      />
    </PopoverIconButton>
  );
}
