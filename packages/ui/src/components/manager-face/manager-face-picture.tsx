import { FILE_ICON_INK, MANAGER_FACE_FILL } from "@repo/brand/palette";
import type { ManagerFace } from "@repo/features/manager-face";
import { MANAGER_FACE_GLYPH_INK } from "@repo/features/manager-face-ink";
import { glyphKey } from "@repo/features/section-icon-model";
import type { TaskSectionIconColor } from "@repo/features/task-section-wire";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { icons, type LucideIcon } from "../../icons/icons.js";
import { MANAGER_FACE_CHARACTER_DRAWING } from "./manager-face-characters.js";

/**
 * manager-face-picture.tsx -- a Manager's face drawn as one standalone SVG, its colors written in: the picture Slack shows beside a Manager's post.
 *
 * It draws what the window's face draws (`manager-face.tsx`) at rest: the
 * character smiling in its color's fill, the emoji on a disc of that fill,
 * or the Lucide glyph bare in its color's ink, each in the light theme's
 * values, since the picture is drawn once for every reader and Slack's
 * light theme is its default. It reads no stylesheet and no custom
 * property, so a server draws it outside any window.
 *
 * An emoji is drawn from its own SVG, which its caller fetches and hands
 * in, since a picture drawn off a screen has no emoji font to draw it with;
 * a face whose emoji came without its SVG, or whose glyph this build's
 * Lucide does not know, is drawn as its character, which every face keeps.
 */

/** The picture's side in pixels, the 512 Slack recommends for an avatar, so it stays sharp on a high-density screen. */
const MANAGER_FACE_PICTURE_SIDE = 512;

/** What the picture is, named for a reader who cannot see it. */
const PICTURE_TITLE = "A Manager's face";

/** The picture's own box, every drawing below placed in it. */
const BOX = 100;

/** An emoji's side in the box's units, drawn from its vector, about two thirds of its disc as the window's face draws it, so the fill rings it. */
const EMOJI_SIDE = 64;

/** How far a glyph stands in from the picture's edge, so Slack's rounded corner never clips its strokes. */
const GLYPH_INSET = 8;

/** The Kawaii mask's id, which one face alone in its picture never shares. */
const MASK_ID = "face";

/** The file tree's ink each section color is, which a glyph face is drawn in. */
const SECTION_INK = {
  red: FILE_ICON_INK.RED.LIGHT,
  orange: FILE_ICON_INK.ORANGE.LIGHT,
  yellow: FILE_ICON_INK.YELLOW.LIGHT,
  green: FILE_ICON_INK.GREEN.LIGHT,
  teal: FILE_ICON_INK.TEAL.LIGHT,
  blue: FILE_ICON_INK.BLUE.LIGHT,
  purple: FILE_ICON_INK.PURPLE.LIGHT,
  pink: FILE_ICON_INK.PINK.LIGHT,
} as const satisfies Record<TaskSectionIconColor, string>;

/** Lucide's every glyph, by its PascalCase name. */
const LUCIDE_GLYPHS: Readonly<Record<string, LucideIcon>> = icons;

/** A glyph found in Lucide by its name, or nothing for a name it does not know. */
function lucideGlyph(glyph: string): LucideIcon | undefined {
  const key = glyphKey(glyph);

  return Object.hasOwn(LUCIDE_GLYPHS, key) ? LUCIDE_GLYPHS[key] : undefined;
}

/** An SVG as an image's address, whatever characters it spells. */
function svgAddress(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");

  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

/** What the face draws in the picture's box: its emoji on a disc, its glyph bare, or its character. */
function faceDrawing(face: ManagerFace, emojiSvg: string | undefined): ReactNode {
  const fill = MANAGER_FACE_FILL[face.color].LIGHT;

  if (face.emoji !== undefined && emojiSvg !== undefined) {
    const inset = (BOX - EMOJI_SIDE) / 2;

    return (
      <>
        <circle cx={BOX / 2} cy={BOX / 2} r={BOX / 2} fill={fill} />
        <image
          x={inset}
          y={inset}
          width={EMOJI_SIDE}
          height={EMOJI_SIDE}
          href={svgAddress(emojiSvg)}
        />
      </>
    );
  }

  const Glyph = face.glyph === undefined ? undefined : lucideGlyph(face.glyph);

  if (Glyph !== undefined) {
    const ink = MANAGER_FACE_GLYPH_INK[face.color];

    return (
      <Glyph
        x={GLYPH_INSET}
        y={GLYPH_INSET}
        size={BOX - 2 * GLYPH_INSET}
        color={ink === undefined ? FILE_ICON_INK.GRAY.LIGHT : SECTION_INK[ink]}
      />
    );
  }

  const { Drawing, viewBox } = MANAGER_FACE_CHARACTER_DRAWING[face.character];

  return <Drawing mood="happy" color={fill} size={BOX} viewBox={viewBox} uniqueId={MASK_ID} />;
}

/** The face as a whole SVG document, its emoji drawn from `emojiSvg` where it wears one. */
export function managerFacePictureSvg(face: ManagerFace, emojiSvg?: string): string {
  return renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={MANAGER_FACE_PICTURE_SIDE}
      height={MANAGER_FACE_PICTURE_SIDE}
      viewBox={`0 0 ${BOX} ${BOX}`}
    >
      <title>{PICTURE_TITLE}</title>
      {faceDrawing(face, emojiSvg)}
    </svg>,
  );
}
