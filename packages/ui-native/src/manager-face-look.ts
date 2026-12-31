import type { ManagerFace, ManagerFaceColor } from "@repo/features/manager-face";
import { MANAGER_FACE_GLYPH_INK } from "@repo/features/manager-face-ink";
import { type Glyph, lucideGlyph } from "./glyph.js";
import { sectionInk } from "./section-ink.js";
import { MANAGER_FACE_FILL } from "./tokens/manager-face-fills.js";

const MANAGER_FACE_STATE = {
  REST: "rest",
  WORKING: "working",
} as const;

const MANAGER_FACES_FOLDER = "ManagerFaces";

export function managerFaceAsset(face: ManagerFace, working: boolean): string {
  const state = working ? MANAGER_FACE_STATE.WORKING : MANAGER_FACE_STATE.REST;

  return `${MANAGER_FACES_FOLDER}/${face.character}-${state}-${face.color}`;
}

export const MANAGER_FACE_EMOJI_SCALE = 0.84;

export function managerColorFill(color: ManagerFaceColor, dark: boolean): string {
  const fill = MANAGER_FACE_FILL[color];

  return dark ? fill.DARK : fill.LIGHT;
}

export const MANAGER_FACE_GLYPH_SCALE = 0.8;

export function managerFaceGlyph(face: ManagerFace): Glyph | undefined {
  return face.glyph === undefined ? undefined : lucideGlyph(face.glyph);
}

export function managerGlyphInk(face: ManagerFace, dark: boolean): string | undefined {
  const ink = MANAGER_FACE_GLYPH_INK[face.color];

  return ink === undefined ? undefined : sectionInk(ink, dark);
}

export function managerFaceInk(face: ManagerFace, dark: boolean, text: string): string {
  return managerGlyphInk(face, dark) ?? text;
}
