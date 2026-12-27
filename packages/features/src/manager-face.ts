import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFaceCharacter,
  type ManagerFaceColor,
} from "@repo/wire/agents";
import { emojiPresentation } from "./emoji-wire.js";

export {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFaceCharacter,
  type ManagerFaceColor,
  managerFacePickSchema,
  managerFaceSchema,
} from "@repo/wire/agents";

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

export function managerFaceName(face: ManagerFace): string {
  const color = MANAGER_FACE_COLOR_NAME[face.color];

  if (face.emoji !== undefined) return `${color} ${face.emoji}`;

  if (face.glyph !== undefined) return `${color} ${face.glyph.replaceAll("-", " ")}`;

  return `${color} ${MANAGER_FACE_CHARACTER_NAME[face.character].toLowerCase()}`;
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
