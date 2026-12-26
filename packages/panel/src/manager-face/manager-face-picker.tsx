import {
  EMOJI_SKIN_TONES,
  type EmojiGroup,
  type EmojiSkinTone,
  tonedEmojiGroups,
} from "@repo/features/emoji-model";
import { emojiPresentation } from "@repo/features/emoji-wire";
import {
  glyphManagerFace,
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_CHARACTER_NAME,
  MANAGER_FACE_COLOR,
  MANAGER_FACE_COLOR_NAME,
  MANAGER_FACE_PICK_COLORS,
  type ManagerFaceCharacter,
  type ManagerFaceColor,
  type ManagerFace as ManagerFaceValue,
  managerFaceName,
} from "@repo/features/manager-face";
import { noMatchWords } from "@repo/features/words";
import {
  BUTTON_SIZE,
  type ButtonSize,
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
  IconPickerMenuPanel,
  PopoverIconButton,
} from "@repo/ui";
import { SmilePlusIcon } from "@repo/ui/icons";
import { type RefObject, useCallback, useId, useMemo, useRef, useState } from "react";
import {
  IconPickerEmoji,
  type IconPickerEmojiColors,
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
  CHARACTERS: "characters",
  ICONS: "icons",
  EMOJI: "emoji",
} as const;

type FaceKind = (typeof FACE_KIND)[keyof typeof FACE_KIND];

const OPENED_IN = {
  RECENT: "recent",
  CHARACTERS: "characters",
  EMOJI: "emoji",
} as const;

type OpenedIn = (typeof OPENED_IN)[keyof typeof OPENED_IN];

interface Opened {
  readonly group: OpenedIn;
  readonly kind: FaceKind;
  readonly choice: string;
}

interface FaceChoice {
  readonly kind: FaceKind;
  readonly name: string;
}

function choiceOf(face: ManagerFaceValue): FaceChoice {
  if (face.emoji !== undefined)
    return { kind: FACE_KIND.EMOJI, name: emojiPresentation(face.emoji) };

  if (face.glyph !== undefined) return { kind: FACE_KIND.ICONS, name: face.glyph };

  return { kind: FACE_KIND.CHARACTERS, name: face.character };
}

const CHARACTERS = Object.values(MANAGER_FACE_CHARACTER);

const FIRST_CHARACTER = MANAGER_FACE_CHARACTER.GHOST;

const ASKED_COLORS: readonly IconPickerColor<ManagerFaceColor>[] = [
  MANAGER_FACE_COLOR.GRAY,
  ...MANAGER_FACE_PICK_COLORS.filter((color) => color !== MANAGER_FACE_COLOR.GRAY),
].map((value) => ({ value, label: MANAGER_FACE_COLOR_NAME[value] }));

const RECENT_MOST = 10;

const SEARCH_FACES = "Search characters, icons and emoji";

const FACE_KIND_LABEL = "Face kind";
const CHARACTERS_LABEL = "Characters";
const ICONS_LABEL = "Icons";
const EMOJI_LABEL = "Emoji";

const FACE_KIND_NAME = {
  [FACE_KIND.CHARACTERS]: CHARACTERS_LABEL,
  [FACE_KIND.ICONS]: ICONS_LABEL,
  [FACE_KIND.EMOJI]: EMOJI_LABEL,
} as const satisfies Record<FaceKind, string>;

const RECENT_LABEL = "Recent";

const NO_FACE_MATCHES = noMatchWords({
  one: "character, icon or emoji",
  many: "characters, icons or emoji",
});

const MANAGER_FACE = "Manager face";

const SKIN_TONE_LABEL = "Skin tone";

const SKIN_TONES: readonly IconPickerColor<EmojiSkinTone>[] = EMOJI_SKIN_TONES.map(
  ({ tone, name }) => ({ value: tone, label: name }),
);

export interface ManagerFaceSkinTone {
  readonly value: EmojiSkinTone;
  readonly choose: (tone: EmojiSkinTone) => void;
}

export interface ManagerFaceRecent {
  readonly read: () => readonly ManagerFaceValue[];
  readonly write: (faces: readonly ManagerFaceValue[]) => void;
}

function sameChoice(one: ManagerFaceValue, other: ManagerFaceValue): boolean {
  const mine = choiceOf(one);
  const theirs = choiceOf(other);

  return mine.kind === theirs.kind && mine.name === theirs.name;
}

export function recentFaces(
  recent: readonly ManagerFaceValue[],
  picked: ManagerFaceValue,
): ManagerFaceValue[] {
  return [picked, ...recent.filter((one) => !sameChoice(one, picked))].slice(0, RECENT_MOST);
}

function charactersFound(query: string): ManagerFaceCharacter[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== "");

  return CHARACTERS.filter((character) => {
    const name = MANAGER_FACE_CHARACTER_NAME[character].toLowerCase();

    return words.every((word) => name.includes(word));
  });
}

function sameEmoji(standing: string | undefined, emoji: string): standing is string {
  return standing !== undefined && emojiPresentation(standing) === emojiPresentation(emoji);
}

function chosenEmoji(face: ManagerFaceValue | undefined): string | undefined {
  return face?.emoji === undefined ? undefined : emojiPresentation(face.emoji);
}

function emojiFace(standing: ManagerFaceValue | undefined, emoji: string): ManagerFaceValue {
  return {
    character: standing?.character ?? FIRST_CHARACTER,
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

function SkinToneHand({ tone }: { tone: EmojiSkinTone }): React.JSX.Element {
  return (
    <span className="font-emoji text-foreground">
      {EMOJI_SKIN_TONES.find((each) => each.tone === tone)?.hand}
    </span>
  );
}

function SkinTonePick({
  skinTone,
  open,
  onOpen,
  onClose,
}: {
  skinTone: ManagerFaceSkinTone;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <IconPickerChoice
      label={SKIN_TONE_LABEL}
      pressed={false}
      stop
      face={<SkinToneHand tone={skinTone.value} />}
      popup
      flyout={
        open
          ? {
              label: SKIN_TONE_LABEL,
              columns: 6,
              refocuses: true,
              content: (
                <IconPickerColors
                  colors={SKIN_TONES}
                  starts={skinTone.value}
                  face={(tone) => <SkinToneHand tone={tone} />}
                  onColor={(tone) => {
                    skinTone.choose(tone);
                    onClose();
                  }}
                />
              ),
              onClose,
            }
          : undefined
      }
      onPress={open ? onClose : onOpen}
    />
  );
}

interface TonedEmoji {
  readonly groups: readonly EmojiGroup[] | undefined;
  readonly failed: boolean;
}

function useTonedEmoji(tone: EmojiSkinTone): TonedEmoji {
  const { data, isError } = useEmojiGroups();

  const groups = useMemo(
    () => (data === undefined ? undefined : tonedEmojiGroups(data, tone)),
    [data, tone],
  );

  return { groups, failed: isError };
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

function FaceCell({
  group,
  face,
  label,
  pressed,
  stop,
  props,
}: {
  group: OpenedIn;
  face: ManagerFaceValue;
  label: string;
  pressed: boolean;
  stop: boolean;
  props: GridProps;
}): React.JSX.Element {
  const { kind, name: choice } = choiceOf(face);

  const open =
    props.opened?.group === group && props.opened.kind === kind && props.opened.choice === choice;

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
      onPress={() => props.onOpen({ group, kind, choice })}
    />
  );
}

function chosenCharacter(
  face: ManagerFaceValue | undefined,
  character: ManagerFaceCharacter,
): boolean {
  return (
    face !== undefined &&
    face.emoji === undefined &&
    face.glyph === undefined &&
    face.character === character
  );
}

function characterCell(
  props: GridProps,
  group: OpenedIn,
  character: ManagerFaceCharacter,
  stop: boolean,
): React.JSX.Element {
  const pressed = chosenCharacter(props.face, character);
  const color = pressed && props.face !== undefined ? props.face.color : MANAGER_FACE_COLOR.GRAY;

  return (
    <FaceCell
      key={character}
      group={group}
      face={{ character, color }}
      label={MANAGER_FACE_CHARACTER_NAME[character]}
      pressed={pressed}
      stop={stop}
      props={props}
    />
  );
}

function CharacterFaces(
  props: GridProps & { recent: readonly ManagerFaceValue[] },
): React.JSX.Element {
  const { face, recent } = props;
  const recentChosen = (one: ManagerFaceValue) => face !== undefined && sameChoice(face, one);
  const chosenAt = recent.findIndex(recentChosen);
  const characterAt = CHARACTERS.findIndex((character) => chosenCharacter(face, character));

  const stopAt = chosenAt !== -1 ? chosenAt : characterAt !== -1 ? recent.length + characterAt : 0;

  return (
    <>
      {recent.length === 0 ? null : (
        <IconPickerGroup name={RECENT_LABEL}>
          {recent.map((one, at) => {
            const pressed = recentChosen(one);
            const shown = pressed && face !== undefined ? face : one;

            return (
              <FaceCell
                key={at}
                group={OPENED_IN.RECENT}
                face={shown}
                label={managerFaceName(shown)}
                pressed={pressed}
                stop={at === stopAt}
                props={props}
              />
            );
          })}
        </IconPickerGroup>
      )}
      <IconPickerGroup name={CHARACTERS_LABEL}>
        {CHARACTERS.map((character, at) =>
          characterCell(props, OPENED_IN.CHARACTERS, character, recent.length + at === stopAt),
        )}
      </IconPickerGroup>
    </>
  );
}

function openedEmoji(opened: Opened | undefined): string | undefined {
  return opened?.group === OPENED_IN.EMOJI ? opened.choice : undefined;
}

function EmojiFaces({
  face,
  tone,
  opened,
  colors,
  onEmoji,
}: {
  face: ManagerFaceValue | undefined;
  tone: EmojiSkinTone;
  opened: Opened | undefined;
  colors: IconPickerEmojiColors;
  onEmoji: (emoji: string) => void;
}): React.JSX.Element {
  const emoji = useTonedEmoji(tone);

  return (
    <IconPickerEmoji
      groups={emoji.groups}
      failed={emoji.failed}
      query=""
      chosen={chosenEmoji(face)}
      onEmoji={onEmoji}
      colors={colors}
      opened={openedEmoji(opened)}
    />
  );
}

function FoundFaces(
  props: GridProps & {
    query: string;
    tone: EmojiSkinTone;
    colors: IconPickerEmojiColors;
    onEmoji: (emoji: string) => void;
  },
): React.JSX.Element {
  const emoji = useTonedEmoji(props.tone);
  const characters = charactersFound(props.query);

  const glyphs = useGlyphsFound({
    query: props.query,
    chosen: props.face?.glyph,
    opened: props.glyphOpened,
    colors: props.glyphs,
  });

  return (
    <IconPickerEmoji
      groups={emoji.groups}
      failed={emoji.failed}
      query={props.query}
      chosen={chosenEmoji(props.face)}
      onEmoji={props.onEmoji}
      colors={props.colors}
      opened={openedEmoji(props.opened)}
      beside={{
        found:
          characters.length === 0 && glyphs.found === undefined
            ? undefined
            : (stop) => (
                <>
                  {characters.length === 0 ? null : (
                    <IconPickerGroup name={CHARACTERS_LABEL}>
                      {characters.map((character, at) =>
                        characterCell(props, OPENED_IN.CHARACTERS, character, stop && at === 0),
                      )}
                    </IconPickerGroup>
                  )}
                  {glyphs.found?.(stop && characters.length === 0)}
                </>
              ),
        unloaded: glyphs.unloaded,
        noMatch: NO_FACE_MATCHES,
      }}
    />
  );
}

export function ManagerFacePicker({
  face,
  recent: kept,
  skinTone,
  search,
  height = ICON_PICKER_HEIGHT.FIXED,
  onChange,
}: {
  face: ManagerFaceValue | undefined;
  recent: ManagerFaceRecent;
  skinTone: ManagerFaceSkinTone;
  search?: RefObject<HTMLInputElement | null> | undefined;
  height?: IconPickerHeight | undefined;
  onChange: (next: ManagerFaceValue) => void;
}): React.JSX.Element {
  const [kind, setKind] = useState<FaceKind>(() =>
    face === undefined ? FACE_KIND.CHARACTERS : choiceOf(face).kind,
  );

  const [query, setQuery] = useState("");
  const [recent] = useState(() => kept.read());
  const [opened, setOpened] = useState<Opened | undefined>(undefined);
  const [glyphOpened, setGlyphOpened] = useState<IconPickerOpenedGlyph | undefined>(undefined);
  const [toneOpen, setToneOpen] = useState(false);
  const panelId = useId();

  const tabIds = {
    [FACE_KIND.CHARACTERS]: useId(),
    [FACE_KIND.ICONS]: useId(),
    [FACE_KIND.EMOJI]: useId(),
  } satisfies Record<FaceKind, string>;

  const latest = useRef({ kept, onChange });
  latest.current = { kept, onChange };

  const pick = useCallback((next: ManagerFaceValue) => {
    const owner = latest.current;

    owner.kept.write(recentFaces(owner.kept.read(), next));
    setOpened(undefined);
    setGlyphOpened(undefined);
    owner.onChange(next);
  }, []);

  const open = useCallback((next: Opened) => {
    setToneOpen(false);
    setGlyphOpened(undefined);
    setOpened((was) =>
      was?.group === next.group && was.kind === next.kind && was.choice === next.choice
        ? undefined
        : next,
    );
  }, []);

  const openGlyph = useCallback((group: string, glyph: string) => {
    setToneOpen(false);
    setOpened(undefined);
    setGlyphOpened((was) =>
      was?.group === group && was.glyph === glyph ? undefined : { group, glyph },
    );
  }, []);

  const close = useCallback(() => {
    setToneOpen(false);
    setOpened(undefined);
    setGlyphOpened(undefined);
  }, []);

  const openEmoji = useCallback(
    (emoji: string) => open({ group: OPENED_IN.EMOJI, kind: FACE_KIND.EMOJI, choice: emoji }),
    [open],
  );

  const emojiColors = useMemo<IconPickerEmojiColors>(
    () => ({
      chosen: (emoji) => <ManagerFace face={emojiFace(face, emoji)} size={MANAGER_FACE_SIZE.ROW} />,
      colors: (emoji) => faceColors(emojiFace(face, emoji), pick),
      onClose: close,
    }),
    [face, pick, close],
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

  const searching = query.trim() !== "";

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
      beside={
        searching || kind === FACE_KIND.EMOJI ? (
          <SkinTonePick
            skinTone={skinTone}
            open={toneOpen}
            onOpen={() => {
              close();
              setToneOpen(true);
            }}
            onClose={close}
          />
        ) : undefined
      }
      legend={FACE_KIND_NAME[kind]}
      panel={{ id: panelId, labelledBy: tabIds[kind] }}
      height={height}
    >
      {searching ? (
        <FoundFaces
          {...props}
          query={query}
          tone={skinTone.value}
          colors={emojiColors}
          onEmoji={openEmoji}
        />
      ) : kind === FACE_KIND.CHARACTERS ? (
        <CharacterFaces {...props} recent={recent} />
      ) : kind === FACE_KIND.ICONS ? (
        <IconPickerGlyphs chosen={face?.glyph} opened={glyphOpened} colors={glyphs} />
      ) : (
        <EmojiFaces
          face={face}
          tone={skinTone.value}
          opened={opened}
          colors={emojiColors}
          onEmoji={openEmoji}
        />
      )}
    </IconPicker>
  );
}

export function ManagerFaceWell({
  face,
  recent,
  skinTone,
  open,
  onOpenChange,
  onChange,
  size = BUTTON_SIZE.CONTROL,
  disabled,
  finalFocus,
  ref,
}: {
  face: ManagerFaceValue | undefined;
  recent: ManagerFaceRecent;
  skinTone: ManagerFaceSkinTone;
  open: boolean;
  onOpenChange: (open: boolean, away: boolean) => void;
  onChange: (next: ManagerFaceValue) => void;
  size?: ButtonSize | undefined;
  disabled?: boolean | undefined;
  finalFocus?: (() => HTMLElement | null | undefined) | undefined;
  ref?: RefObject<HTMLButtonElement | null> | undefined;
}): React.JSX.Element {
  const search = useRef<HTMLInputElement | null>(null);

  return (
    <PopoverIconButton
      icon={
        face === undefined ? (
          <SmilePlusIcon className="text-muted-foreground" />
        ) : (
          <ManagerFace face={face} size={MANAGER_FACE_SIZE.ROW} />
        )
      }
      label={face === undefined ? "Pick face" : `Change face, ${managerFaceName(face)}`}
      title={MANAGER_FACE}
      open={open}
      onOpenChange={onOpenChange}
      size={size}
      disabled={disabled}
      initialFocus={search}
      finalFocus={finalFocus}
      ref={ref}
    >
      <ManagerFacePicker
        face={face}
        recent={recent}
        skinTone={skinTone}
        search={search}
        onChange={(next) => {
          onChange(next);
          onOpenChange(false, false);
        }}
      />
    </PopoverIconButton>
  );
}

export function ManagerFaceMenuPanel({
  face,
  recent,
  skinTone,
  onChange,
}: {
  face: ManagerFaceValue | undefined;
  recent: ManagerFaceRecent;
  skinTone: ManagerFaceSkinTone;
  onChange: (next: ManagerFaceValue) => void;
}): React.JSX.Element {
  return (
    <IconPickerMenuPanel>
      <ManagerFacePicker face={face} recent={recent} skinTone={skinTone} onChange={onChange} />
    </IconPickerMenuPanel>
  );
}
