import { FILE_ICON_INK, MANAGER_FACE_FILL } from "@repo/brand/palette";
import type { ManagerFace } from "@repo/features/manager-face";
import { MANAGER_FACE_GLYPH_INK } from "@repo/features/manager-face-ink";
import { glyphKey } from "@repo/features/section-icon-model";
import type { TaskSectionIconColor } from "@repo/features/task-section-wire";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { icons, type LucideIcon } from "../../icons/icons.js";
import { MANAGER_FACE_CHARACTER_DRAWING } from "./manager-face-characters.js";

const MANAGER_FACE_PICTURE_SIDE = 512;

const PICTURE_TITLE = "A Manager's face";

const BOX = 100;

const EMOJI_SIDE = 64;

const GLYPH_INSET = 8;

const MASK_ID = "face";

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

const LUCIDE_GLYPHS: Readonly<Record<string, LucideIcon>> = icons;

function lucideGlyph(glyph: string): LucideIcon | undefined {
  const key = glyphKey(glyph);

  return Object.hasOwn(LUCIDE_GLYPHS, key) ? LUCIDE_GLYPHS[key] : undefined;
}

function svgAddress(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");

  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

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
