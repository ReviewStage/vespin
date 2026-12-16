import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import type { EmojiGroup } from "@repo/features/emoji-model";
import { findEmoji } from "@repo/features/emoji-model";
import { emojiPresentation, emojiSchema } from "@repo/features/emoji-wire";
import {
  glyphManagerFace,
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_CHARACTER_NAME,
  MANAGER_FACE_COLOR,
  MANAGER_FACE_PICK_COLORS,
  type ManagerFace,
  type ManagerFaceCharacter,
  type ManagerFaceColor,
  sameManagerFace,
} from "@repo/features/manager-face";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import {
  findGlyphs,
  type GlyphChoice,
  glyphKey,
  isSuggestedGlyph,
} from "@repo/features/section-icon-model";
import { sectionGlyphWords } from "@repo/features/task-sections-model";
import { VIEW_CHOICE_LIST_BOUNDS } from "@repo/features/view-choice-wire";
import { Schema } from "effect";

export const FACE_TAB = {
  CHARACTERS: "characters",
  ICONS: "icons",
  EMOJI: "emoji",
} as const;

export type FaceTab = (typeof FACE_TAB)[keyof typeof FACE_TAB];

export const FACE_PICKER_WORDS = {
  CHARACTERS: "Characters",
  ICONS: "Icons",
  EMOJI: "Emoji",
  RECENT: "Recent",
  SUGGESTED: "Suggested",
  ALL_ICONS: "All icons",
} as const;

const RECENT_FACES_MOST = VIEW_CHOICE_LIST_BOUNDS.RECENT;

const SWATCH_FIRST_ROW = 5;

export const FACE_COLORS: readonly ManagerFaceColor[] = MANAGER_FACE_PICK_COLORS;

export const FACE_COLOR_ROWS: readonly (readonly ManagerFaceColor[])[] = [
  FACE_COLORS.slice(0, SWATCH_FIRST_ROW),
  FACE_COLORS.slice(SWATCH_FIRST_ROW),
];

export function swatchRows(
  ringSide: number,
  availableWidth: number,
): readonly (readonly ManagerFaceColor[])[] {
  if (ringSide * SWATCH_FIRST_ROW <= availableWidth) return FACE_COLOR_ROWS;

  const perRow = Math.max(1, Math.floor(availableWidth / ringSide));

  return Array.from({ length: Math.ceil(FACE_COLORS.length / perRow) }, (_, at) =>
    FACE_COLORS.slice(at * perRow, (at + 1) * perRow),
  );
}

const CHARACTER_KEYWORDS: Readonly<Record<ManagerFaceCharacter, readonly string[]>> = {
  [MANAGER_FACE_CHARACTER.GHOST]: ["Ghost", "boo", "spirit", "spooky"],
  [MANAGER_FACE_CHARACTER.PLANET]: ["Planet", "space", "saturn", "orbit", "ring"],
  [MANAGER_FACE_CHARACTER.CAT]: ["Cat", "kitty", "kitten", "pet", "feline"],
  [MANAGER_FACE_CHARACTER.BACKPACK]: ["Backpack", "bag", "pack", "school", "travel"],
  [MANAGER_FACE_CHARACTER.MUG]: ["Mug", "coffee", "cup", "tea", "drink"],
  [MANAGER_FACE_CHARACTER.SPEECH_BUBBLE]: ["Speech bubble", "chat", "message", "talk", "comment"],
};

const isEmoji = Schema.is(emojiSchema);

export type FaceCell = {
  readonly key: string;
  readonly label: string;
  readonly face: ManagerFace;
  readonly disc: boolean;
  readonly picked: boolean;
};

export type FaceGroup = {
  readonly key: string;
  readonly name: string;
  readonly cells: readonly FaceCell[];
};

export type FacePickerState = {
  readonly tab: FaceTab;
  readonly query: string;
  readonly color: ManagerFaceColor;
  readonly recent: readonly ManagerFace[];
  readonly standing: ManagerFace | undefined;
  readonly glyphs: readonly GlyphChoice[];
  readonly emoji: readonly EmojiGroup[] | undefined;
};

export type FaceCommitInput = {
  readonly initialFace: ManagerFace | undefined;
  readonly draftFace: ManagerFace;
  readonly initialName: string | undefined;
  readonly draftName: string;
};

export type FaceCommitPlan = {
  readonly canSave: boolean;
  readonly faceToSave: ManagerFace | undefined;
  readonly nameToSave: string | undefined;
};

function sameLook(one: ManagerFace | undefined, other: ManagerFace): boolean {
  if (one === undefined) return false;

  if (wearsMark(one) || wearsMark(other))
    return sameEmoji(one.emoji, other.emoji) && sameGlyph(one.glyph, other.glyph);

  return one.character === other.character;
}

function sameEmoji(one: string | undefined, other: string | undefined): boolean {
  if (one === undefined || other === undefined) return one === other;

  return emojiPresentation(one) === emojiPresentation(other);
}

function sameGlyph(one: string | undefined, other: string | undefined): boolean {
  if (one === undefined || other === undefined) return one === other;

  return glyphKey(one) === glyphKey(other);
}

function wearsMark(face: ManagerFace): boolean {
  return face.emoji !== undefined || face.glyph !== undefined;
}

function lookKey(face: ManagerFace): string {
  if (face.emoji !== undefined) return emojiPresentation(face.emoji);

  return face.glyph === undefined ? face.character : glyphKey(face.glyph);
}

function lookLabel(face: ManagerFace): string {
  if (face.emoji !== undefined) return face.emoji;

  return face.glyph === undefined
    ? MANAGER_FACE_CHARACTER_NAME[face.character]
    : sectionGlyphWords(face.glyph);
}

function emojiFace(emoji: string, color: ManagerFaceColor, standing: ManagerFace | undefined) {
  return {
    character: standing?.character ?? MANAGER_FACE_CHARACTER.GHOST,
    color,
    emoji: emojiPresentation(emoji),
  };
}

function cell(face: ManagerFace, standing: ManagerFace | undefined, disc: boolean): FaceCell {
  return {
    key: lookKey(face),
    label: lookLabel(face),
    face,
    disc: disc && face.emoji !== undefined,
    picked: sameLook(standing, face),
  };
}

function characterCell(character: ManagerFaceCharacter, state: FacePickerState): FaceCell {
  return cell({ character, color: state.color }, state.standing, false);
}

function emojiCell(emoji: string, state: FacePickerState): FaceCell {
  const face = emojiFace(emoji, state.color, state.standing);

  return cell(face, state.standing, sameLook(state.standing, face));
}

function glyphCell(glyph: string, state: FacePickerState): FaceCell {
  return cell(glyphManagerFace(state.standing, glyph, state.color), state.standing, false);
}

function charactersFound(tokens: readonly string[]): readonly ManagerFaceCharacter[] {
  return Object.values(MANAGER_FACE_CHARACTER).filter((character) =>
    matchesTokens(CHARACTER_KEYWORDS[character], tokens),
  );
}

function foundGroups(state: FacePickerState): readonly FaceGroup[] {
  const tokens = searchTokens(state.query);
  const typed = state.query.trim();
  const typedOne = isEmoji(typed) ? [typed] : [];

  const named = findEmoji(state.emoji ?? [], state.query)
    .map((one) => one.emoji)
    .filter((one) => emojiPresentation(one) !== emojiPresentation(typed));

  const characters = charactersFound(tokens).map((one) => characterCell(one, state));
  const icons = findGlyphs(state.glyphs, state.query).map((one) => glyphCell(one.glyph, state));
  const emoji = [...typedOne, ...named].map((one) => emojiCell(one, state));

  return [
    { key: FACE_TAB.CHARACTERS, name: FACE_PICKER_WORDS.CHARACTERS, cells: characters },
    { key: FACE_TAB.ICONS, name: FACE_PICKER_WORDS.ICONS, cells: icons },
    { key: FACE_TAB.EMOJI, name: FACE_PICKER_WORDS.EMOJI, cells: emoji },
  ].filter((group) => group.cells.length > 0);
}

export function recentFaces(recent: readonly ManagerFace[], chosen: ManagerFace): ManagerFace[] {
  return [chosen, ...recent.filter((one) => !sameLook(one, chosen))].slice(0, RECENT_FACES_MOST);
}

export function faceGroups(state: FacePickerState): readonly FaceGroup[] {
  if (searchTokens(state.query).length > 0) return foundGroups(state);

  if (state.tab === FACE_TAB.ICONS) {
    const suggested = state.glyphs.filter((one) => isSuggestedGlyph(one.glyph));
    const rest = state.glyphs.filter((one) => !isSuggestedGlyph(one.glyph));

    return [
      {
        key: FACE_PICKER_WORDS.SUGGESTED,
        name: FACE_PICKER_WORDS.SUGGESTED,
        cells: suggested.map((one) => glyphCell(one.glyph, state)),
      },
      {
        key: FACE_PICKER_WORDS.ALL_ICONS,
        name: FACE_PICKER_WORDS.ALL_ICONS,
        cells: rest.map((one) => glyphCell(one.glyph, state)),
      },
    ].filter((group) => group.cells.length > 0);
  }

  if (state.tab === FACE_TAB.EMOJI) {
    const recentEmoji = state.recent
      .filter((face) => face.emoji !== undefined)
      .map((face, at) => ({
        ...cell(face, state.standing, true),
        key: `recent-${String(at)}`,
      }));

    const categories = (state.emoji ?? []).map((group) => ({
      key: group.name,
      name: group.name,
      cells: group.emojis.map((one) => emojiCell(one.emoji, state)),
    }));

    return [
      ...(recentEmoji.length > 0
        ? [{ key: FACE_PICKER_WORDS.RECENT, name: FACE_PICKER_WORDS.RECENT, cells: recentEmoji }]
        : []),
      ...categories,
    ];
  }

  const recent = state.recent.map((face, at) => ({
    ...cell(face, state.standing, true),
    key: String(at),
  }));

  const characters = Object.values(MANAGER_FACE_CHARACTER).map((one) => characterCell(one, state));

  return [
    { key: FACE_PICKER_WORDS.RECENT, name: FACE_PICKER_WORDS.RECENT, cells: recent },
    { key: FACE_TAB.CHARACTERS, name: FACE_PICKER_WORDS.CHARACTERS, cells: characters },
  ].filter((group) => group.cells.length > 0);
}

export function openingTab(standing: ManagerFace | undefined): FaceTab {
  if (standing?.emoji !== undefined) return FACE_TAB.EMOJI;

  return standing?.glyph === undefined ? FACE_TAB.CHARACTERS : FACE_TAB.ICONS;
}

export function openingColor(standing: ManagerFace | undefined): ManagerFaceColor {
  if (standing?.color === MANAGER_FACE_COLOR.PEACH) return MANAGER_FACE_COLOR.ORANGE;

  return standing?.color ?? MANAGER_FACE_COLOR.YELLOW;
}

export function openingFace(standing: ManagerFace | undefined): ManagerFace {
  const color = openingColor(standing);

  if (standing === undefined) return { character: MANAGER_FACE_CHARACTER.GHOST, color };

  return { ...standing, color };
}

export function withFaceColor(face: ManagerFace, color: ManagerFaceColor): ManagerFace {
  return { ...face, color };
}

export function faceCommitPlan(input: FaceCommitInput): FaceCommitPlan {
  const trimmedDraft = input.draftName.trim();

  const canSave =
    input.initialName === undefined ||
    (trimmedDraft !== "" && trimmedDraft.length <= AGENT_BOUNDS.MAX_TITLE_CHARS);

  const baselineFace = input.initialFace === undefined ? undefined : openingFace(input.initialFace);

  const faceToSave =
    baselineFace === undefined || !sameManagerFace(baselineFace, input.draftFace)
      ? input.draftFace
      : undefined;

  const nameToSave =
    input.initialName !== undefined &&
    trimmedDraft !== "" &&
    trimmedDraft.length <= AGENT_BOUNDS.MAX_TITLE_CHARS &&
    trimmedDraft !== input.initialName.trim()
      ? trimmedDraft
      : undefined;

  return { canSave, faceToSave, nameToSave };
}
