// manager-face-picker-model.ts -- what the face picker offers on iOS: its tabs, the colors its swatch offers, Recent, the characters, every Lucide glyph, every emoji by category, what a filter finds, and the face a tap on each picks.

import type { EmojiGroup } from "@repo/features/emoji-model";
import { findEmoji } from "@repo/features/emoji-model";
import { emojiSchema } from "@repo/features/emoji-wire";
import {
  glyphManagerFace,
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_CHARACTER_NAME,
  MANAGER_FACE_COLOR,
  MANAGER_FACE_PICK_COLORS,
  type ManagerFace,
  type ManagerFaceCharacter,
  type ManagerFaceColor,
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

/** The picker's tabs, in the panel's face picker's order and names. */
export const FACE_TAB = {
  CHARACTERS: "characters",
  ICONS: "icons",
  EMOJI: "emoji",
} as const;

export type FaceTab = (typeof FACE_TAB)[keyof typeof FACE_TAB];

/** The picker's words, the panel's own. */
export const FACE_PICKER_WORDS = {
  CHARACTERS: "Characters",
  ICONS: "Icons",
  EMOJI: "Emoji",
  RECENT: "Recent",
  SUGGESTED: "Suggested",
  ALL_ICONS: "All icons",
} as const;

/** How many faces Recent offers: as many as the account keeps, which every device's picker offers alike. */
const RECENT_FACES_MOST = VIEW_CHOICE_LIST_BOUNDS.RECENT;

/** The colors the swatch offers a face in, gray first, as the panel asks a face's colors, then a section icon's colors in their order. */
export const FACE_COLORS: readonly ManagerFaceColor[] = [
  MANAGER_FACE_COLOR.GRAY,
  ...MANAGER_FACE_PICK_COLORS.filter((color) => color !== MANAGER_FACE_COLOR.GRAY),
];

/** Whether a text is one emoji, as a face may wear it. */
const isEmoji = Schema.is(emojiSchema);

/**
 * One face of the grid: what tells it apart in its group, its character,
 * its glyph, or its emoji, which a press hands back; its name; the face a tap picks, which is the
 * face drawn; whether an emoji stands on its color's disc, as the face
 * standing and a recent one do, rather than alone; and whether it is the
 * face standing, whatever its color.
 */
export type FaceCell = {
  readonly key: string;
  readonly label: string;
  readonly face: ManagerFace;
  readonly disc: boolean;
  readonly picked: boolean;
};

/** A named group of the grid's faces. */
export type FaceGroup = {
  readonly key: string;
  readonly name: string;
  readonly cells: readonly FaceCell[];
};

/** What the picker draws from: the tab chosen, the filter's words, the color the swatch holds, the faces picked last, the face standing, every Lucide glyph, and every emoji once loaded. */
export type FacePickerState = {
  readonly tab: FaceTab;
  readonly query: string;
  /** The color a tap picks a character or an emoji in. */
  readonly color: ManagerFaceColor;
  readonly recent: readonly ManagerFace[];
  readonly standing: ManagerFace | undefined;
  /** Every Lucide glyph the asset catalog holds, the suggested first (`@repo/features/section-icon-model`'s `glyphChoices`). */
  readonly glyphs: readonly GlyphChoice[];
  /** Every emoji by category (`@repo/features/emoji-model`'s `emojiGroups`); none while it loads. */
  readonly emoji: readonly EmojiGroup[] | undefined;
};

/** Whether two faces are one choice of the grid whatever their colors: the same emoji or the same glyph, or the same character wearing neither, so a character never matches the face whose glyph or emoji stands over it. */
function sameLook(one: ManagerFace | undefined, other: ManagerFace): boolean {
  if (one === undefined) return false;

  if (wearsMark(one) || wearsMark(other))
    return one.emoji === other.emoji && sameGlyph(one.glyph, other.glyph);

  return one.character === other.character;
}

/** Whether two glyph names draw one Lucide glyph, `flask` and `flask-conical` alike, as the section picker matches them (`glyphKey`); two faces wearing none are alike too. */
function sameGlyph(one: string | undefined, other: string | undefined): boolean {
  if (one === undefined || other === undefined) return one === other;

  return glyphKey(one) === glyphKey(other);
}

/** Whether a face wears an emoji or a glyph in its character's place. */
function wearsMark(face: ManagerFace): boolean {
  return face.emoji !== undefined || face.glyph !== undefined;
}

/** What tells a choice of its group apart, whatever its color: its emoji, its glyph as Lucide draws it (`glyphKey`), or its character's word. Note that a glyph's name may spell a character's word ("cat"), so Recent, which holds both, tells its faces apart by their place instead. */
function lookKey(face: ManagerFace): string {
  if (face.emoji !== undefined) return face.emoji;

  return face.glyph === undefined ? face.character : glyphKey(face.glyph);
}

/** What a face is called in the grid: its emoji, its glyph's words, or its character's name. */
function lookLabel(face: ManagerFace): string {
  if (face.emoji !== undefined) return face.emoji;

  return face.glyph === undefined
    ? MANAGER_FACE_CHARACTER_NAME[face.character]
    : sectionGlyphWords(face.glyph);
}

/** A face as an emoji, worn over the standing face's character, which a build before the emoji draws, or the first character where none stands. */
function emojiFace(emoji: string, color: ManagerFaceColor, standing: ManagerFace | undefined) {
  return {
    character: standing?.character ?? MANAGER_FACE_CHARACTER.GHOST,
    color,
    emoji,
  };
}

/** A face as the grid draws it and a tap picks it: in its color, an emoji on its disc where `disc`, named by its character or its emoji. */
function cell(face: ManagerFace, standing: ManagerFace | undefined, disc: boolean): FaceCell {
  return {
    key: lookKey(face),
    label: lookLabel(face),
    face,
    disc: disc && face.emoji !== undefined,
    picked: sameLook(standing, face),
  };
}

/** A character in the swatch's color, as a tap picks it. */
function characterCell(character: ManagerFaceCharacter, state: FacePickerState): FaceCell {
  return cell({ character, color: state.color }, state.standing, false);
}

/** An emoji in the swatch's color, as a tap picks it: on its disc where it is the face standing, and alone otherwise, which the grid draws with no disc. */
function emojiCell(emoji: string, state: FacePickerState): FaceCell {
  const face = emojiFace(emoji, state.color, state.standing);

  return cell(face, state.standing, sameLook(state.standing, face));
}

/** A Lucide glyph in the swatch's color, as a tap picks it, over the standing face's character, which a build before glyph faces draws. */
function glyphCell(glyph: string, state: FacePickerState): FaceCell {
  return cell(glyphManagerFace(state.standing, glyph, state.color), state.standing, false);
}

/** The characters whose name holds every word of `tokens`. */
function charactersFound(tokens: readonly string[]): readonly ManagerFaceCharacter[] {
  return Object.values(MANAGER_FACE_CHARACTER).filter((character) =>
    matchesTokens([MANAGER_FACE_CHARACTER_NAME[character]], tokens),
  );
}

/** What a search finds: the characters whose name holds its words, then the glyphs, then the emoji, one typed into it first, then those whose name holds its words, each under its kind. */
function foundGroups(state: FacePickerState): readonly FaceGroup[] {
  const tokens = searchTokens(state.query);
  const typed = state.query.trim();
  const typedOne = isEmoji(typed) ? [typed] : [];

  const named = findEmoji(state.emoji ?? [], state.query)
    .map((one) => one.emoji)
    .filter((one) => one !== typed);

  const characters = charactersFound(tokens).map((one) => characterCell(one, state));
  const icons = findGlyphs(state.glyphs, state.query).map((one) => glyphCell(one.glyph, state));
  const emoji = [...typedOne, ...named].map((one) => emojiCell(one, state));

  return [
    { key: FACE_TAB.CHARACTERS, name: FACE_PICKER_WORDS.CHARACTERS, cells: characters },
    { key: FACE_TAB.ICONS, name: FACE_PICKER_WORDS.ICONS, cells: icons },
    { key: FACE_TAB.EMOJI, name: FACE_PICKER_WORDS.EMOJI, cells: emoji },
  ].filter((group) => group.cells.length > 0);
}

/** The faces picked last once `chosen` is: it first, in the color it was chosen in, then the rest as they stood with none the same choice, at most `RECENT_FACES_MOST`. */
export function recentFaces(recent: readonly ManagerFace[], chosen: ManagerFace): ManagerFace[] {
  return [chosen, ...recent.filter((one) => !sameLook(one, chosen))].slice(0, RECENT_FACES_MOST);
}

/**
 * The grid's groups, as the panel's face picker lists them. A filter finds
 * characters, glyphs, and emoji alike, each under its kind. With nothing
 * filtered, Characters offers Recent, each face in the color it was chosen
 * in, then the six characters; Icons the section picker's glyphs, Suggested
 * then every other by name; Emoji every emoji by category, none while they
 * load. A character or an emoji stands in the swatch's color, the
 * color a tap picks it in, so what the grid draws is what a tap picks.
 */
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

  if (state.tab === FACE_TAB.EMOJI)
    return (state.emoji ?? []).map((group) => ({
      key: group.name,
      name: group.name,
      cells: group.emojis.map((one) => emojiCell(one.emoji, state)),
    }));

  // Note that Recent's faces are told apart by their place, since a glyph's name may spell a character's word.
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

/** The tab a picker opens on: Emoji or Icons while the face standing wears one, Characters otherwise. */
export function openingTab(standing: ManagerFace | undefined): FaceTab {
  if (standing?.emoji !== undefined) return FACE_TAB.EMOJI;

  return standing?.glyph === undefined ? FACE_TAB.CHARACTERS : FACE_TAB.ICONS;
}

/** The color the swatch opens on: the face standing's, orange for a face still in the `peach` no longer offered, or gray, the first it offers, before a pick at New Manager. */
export function openingColor(standing: ManagerFace | undefined): ManagerFaceColor {
  // Note that `peach`, no longer offered, opens on orange, whose fills it is drawn in, so the swatch always holds a color it offers.
  if (standing?.color === MANAGER_FACE_COLOR.PEACH) return MANAGER_FACE_COLOR.ORANGE;

  return standing?.color ?? MANAGER_FACE_COLOR.GRAY;
}
