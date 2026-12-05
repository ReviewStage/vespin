import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { emojiPresentation, emojiSchema } from "./emoji-wire.js";
import { glyphSchema } from "./glyph-wire.js";

export const MANAGER_FACE_CHARACTER = {
  GHOST: "ghost",
  PLANET: "planet",
  CAT: "cat",
  BACKPACK: "backpack",
  MUG: "mug",
  SPEECH_BUBBLE: "speech-bubble",
} as const;

export type ManagerFaceCharacter =
  (typeof MANAGER_FACE_CHARACTER)[keyof typeof MANAGER_FACE_CHARACTER];

export const MANAGER_FACE_COLOR = {
  YELLOW: "yellow",
  GREEN: "green",
  BLUE: "blue",
  PINK: "pink",
  PURPLE: "purple",
  PEACH: "peach",
  RED: "red",
  ORANGE: "orange",
  TEAL: "teal",
  GRAY: "gray",
} as const;

export type ManagerFaceColor = (typeof MANAGER_FACE_COLOR)[keyof typeof MANAGER_FACE_COLOR];

export const MANAGER_FACE_PICK_COLORS = [
  MANAGER_FACE_COLOR.RED,
  MANAGER_FACE_COLOR.ORANGE,
  MANAGER_FACE_COLOR.YELLOW,
  MANAGER_FACE_COLOR.GREEN,
  MANAGER_FACE_COLOR.TEAL,
  MANAGER_FACE_COLOR.BLUE,
  MANAGER_FACE_COLOR.PURPLE,
  MANAGER_FACE_COLOR.PINK,
  MANAGER_FACE_COLOR.GRAY,
] as const satisfies readonly ManagerFaceColor[];

export const MANAGER_FACE_CHARACTER_NAME = {
  [MANAGER_FACE_CHARACTER.GHOST]: "Ghost",
  [MANAGER_FACE_CHARACTER.PLANET]: "Planet",
  [MANAGER_FACE_CHARACTER.CAT]: "Cat",
  [MANAGER_FACE_CHARACTER.BACKPACK]: "Backpack",
  [MANAGER_FACE_CHARACTER.MUG]: "Mug",
  [MANAGER_FACE_CHARACTER.SPEECH_BUBBLE]: "Speech bubble",
} as const satisfies Record<ManagerFaceCharacter, string>;

export const MANAGER_FACE_COLOR_NAME = {
  [MANAGER_FACE_COLOR.YELLOW]: "Yellow",
  [MANAGER_FACE_COLOR.GREEN]: "Green",
  [MANAGER_FACE_COLOR.BLUE]: "Blue",
  [MANAGER_FACE_COLOR.PINK]: "Pink",
  [MANAGER_FACE_COLOR.PURPLE]: "Purple",
  [MANAGER_FACE_COLOR.PEACH]: "Peach",
  [MANAGER_FACE_COLOR.RED]: "Red",
  [MANAGER_FACE_COLOR.ORANGE]: "Orange",
  [MANAGER_FACE_COLOR.TEAL]: "Teal",
  [MANAGER_FACE_COLOR.GRAY]: "Gray",
} as const satisfies Record<ManagerFaceColor, string>;

export interface ManagerFace {
  readonly character: ManagerFaceCharacter;
  readonly color: ManagerFaceColor;
  readonly emoji?: string;
  readonly glyph?: string;
}

const wearsOne = (face: { readonly emoji?: string; readonly glyph?: string }) =>
  face.emoji === undefined || face.glyph === undefined;

export const managerFaceSchema = EffectSchema.Struct({
  character: literalsReadingUnknown(
    Object.values(MANAGER_FACE_CHARACTER),
    MANAGER_FACE_CHARACTER.GHOST,
  ),
  color: literalsReadingUnknown(Object.values(MANAGER_FACE_COLOR), MANAGER_FACE_COLOR.YELLOW),
  emoji: EffectSchema.optionalKey(emojiSchema),
  glyph: EffectSchema.optionalKey(glyphSchema),
});

export const managerFacePickSchema = EffectSchema.Struct({
  character: EffectSchema.Literals(Object.values(MANAGER_FACE_CHARACTER)),
  color: EffectSchema.Literals(Object.values(MANAGER_FACE_COLOR)),
  emoji: EffectSchema.optionalKey(emojiSchema),
  glyph: EffectSchema.optionalKey(glyphSchema),
}).check(EffectSchema.makeFilter(wearsOne));

export function managerFaceName(face: ManagerFace): string {
  const color = MANAGER_FACE_COLOR_NAME[face.color];

  if (face.emoji !== undefined) return `${color} ${face.emoji}`;

  if (face.glyph !== undefined) return `${color} ${face.glyph.replaceAll("-", " ")}`;

  return `${color} ${MANAGER_FACE_CHARACTER_NAME[face.character].toLowerCase()}`;
}

export const MANAGER_FACES: readonly ManagerFace[] = Object.values(MANAGER_FACE_CHARACTER).flatMap(
  (character) => MANAGER_FACE_PICK_COLORS.map((color) => ({ character, color })),
);

export function managerFacesFound(query: string): readonly ManagerFace[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== "");

  return MANAGER_FACES.filter((face) => {
    const name = managerFaceName(face).toLowerCase();

    return words.every((word) => name.includes(word));
  });
}

export const MANAGER_FACE_FAILED = "Couldn't change the Manager's face.";

export function sameManagerFace(
  one: ManagerFace | undefined,
  other: ManagerFace | undefined,
): boolean {
  return (
    one?.character === other?.character &&
    one?.color === other?.color &&
    one?.emoji === other?.emoji &&
    one?.glyph === other?.glyph
  );
}

export function drawableManagerFace(face: ManagerFace): ManagerFace {
  return face.emoji === undefined ? face : { ...face, emoji: emojiPresentation(face.emoji) };
}

export function glyphManagerFace(
  standing: ManagerFace | undefined,
  glyph: string,
  color: ManagerFaceColor,
): ManagerFace {
  return { character: standing?.character ?? MANAGER_FACE_CHARACTER.GHOST, color, glyph };
}
