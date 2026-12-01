// manager-face-look.ts -- how a Manager's face is drawn: which picture of the asset catalog a character is, at rest or at work, the disc an emoji stands on, and the glyph and ink a Lucide face is drawn bare in.

import type { ManagerFace, ManagerFaceColor } from "@repo/features/manager-face";
import { MANAGER_FACE_GLYPH_INK } from "@repo/features/manager-face-ink";
import { type Glyph, lucideGlyph } from "./glyph.js";
import { sectionInk } from "./section-ink.js";
import { BRAND_COLOR } from "./tokens/brand-colors.js";
import { MANAGER_FACE_FILL } from "./tokens/manager-face-fills.js";

/**
 * Whether a face stands at rest or at work, the word its picture's name
 * carries: `@repo/ui`'s `ManagerFace` smiles at rest and turns excited while
 * its Manager works, and `packages/ui/scripts/native-manager-faces.ts` writes each
 * character in both moods under these words.
 */
const MANAGER_FACE_STATE = {
  REST: "rest",
  WORKING: "working",
} as const;

/** The catalog's folder the faces stand in (`apps/mobile/app.config.ts`'s `MANAGER_FACES_FOLDER`). */
const MANAGER_FACES_FOLDER = "ManagerFaces";

/**
 * The asset catalog's name for `face`, livelier while `working`: one vector
 * picture per character, mood and color, its body filled in the color's
 * light and dark fills, which the app's config writes, so a face costs one
 * image the system draws and caches, wherever it stands.
 */
export function managerFaceAsset(face: ManagerFace, working: boolean): string {
  const state = working ? MANAGER_FACE_STATE.WORKING : MANAGER_FACE_STATE.REST;

  return `${MANAGER_FACES_FOLDER}/${face.character}-${state}-${face.color}`;
}

/** How much of an emoji face's disc its emoji fills, wherever one is drawn. */
export const MANAGER_FACE_EMOJI_SCALE = 0.62;

/** A face color's fill in the theme's shade, the one a character's body is filled with (`MANAGER_FACE_FILL`), as the face picker's swatch offers it. */
export function managerColorFill(color: ManagerFaceColor, dark: boolean): string {
  const fill = MANAGER_FACE_FILL[color];

  return dark ? fill.DARK : fill.LIGHT;
}

/** The disc an emoji face stands on: the fill of its color in the theme's shade. */
export function managerFaceFill(face: ManagerFace, dark: boolean): string {
  return managerColorFill(face.color, dark);
}

/** How much of a face's side a Lucide face's glyph is set at, so its strokes stand inside the seat as a row's glyph does. */
export const MANAGER_FACE_GLYPH_SCALE = 0.8;

/** How thick an emoji face's hairline stands, in points, as the panel's 0.5 px edge. */
export const MANAGER_FACE_EDGE_WIDTH = 0.5;

/** The hairline an emoji face's disc wears: the strong edge's ink in the light, so a pale fill holds its edge on the white ground, as the panel's face draws `--ui-color-border-strong`; none in the dark, where every fill already stands off the ground. */
export function managerFaceEdge(dark: boolean): string | undefined {
  return dark ? undefined : BRAND_COLOR.LIGHT.CHIP_EDGE_STRONG;
}

/** The glyph a Lucide face wears, from the asset catalog; none for a character or an emoji face, or a glyph this build's catalog lacks, which then draws its character, as a build before glyph faces does. */
export function managerFaceGlyph(face: ManagerFace): Glyph | undefined {
  return face.glyph === undefined ? undefined : lucideGlyph(face.glyph);
}

/** The ink a Lucide face is drawn bare in, as a section's glyph wears its color: its color's section ink in the theme's shade, or `text`, the words' own, for gray (`MANAGER_FACE_GLYPH_INK`). */
export function managerFaceInk(face: ManagerFace, dark: boolean, text: string): string {
  const ink = MANAGER_FACE_GLYPH_INK[face.color];

  return ink === undefined ? text : sectionInk(ink, dark);
}
