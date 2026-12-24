import {
  drawableManagerFace,
  MANAGER_FACE_COLOR,
  type ManagerFaceColor,
  type ManagerFace as ManagerFaceValue,
} from "@repo/features/manager-face";
import { MANAGER_FACE_GLYPH_INK } from "@repo/features/manager-face-ink";
import { type ReactNode, useId } from "react";
import type { KawaiiProps } from "react-kawaii";
import { GLYPH } from "../../icons/glyph-registry.js";
import { NamedGlyph } from "../icon-picker/icon-picker-glyphs.js";
import { useFacesShowWork, WorkingMark } from "../working-mark/working-mark.js";
import { MANAGER_FACE_CHARACTER_DRAWING as CHARACTER } from "./manager-face-characters.js";

export const MANAGER_FACE_SIZE = {
  ROW: "row",
  MESSAGE: "message",
  HEADER: "header",
  WORDS: "words",
  FILL: "fill",
} as const;

export type ManagerFaceSize = (typeof MANAGER_FACE_SIZE)[keyof typeof MANAGER_FACE_SIZE];

const MOOD = {
  RESTING: "happy",
  WORKING: "excited",
} as const satisfies Record<string, NonNullable<KawaiiProps["mood"]>>;

const FILL_CLASS = {
  [MANAGER_FACE_COLOR.YELLOW]: "text-manager-face-yellow",
  [MANAGER_FACE_COLOR.GREEN]: "text-manager-face-green",
  [MANAGER_FACE_COLOR.BLUE]: "text-manager-face-blue",
  [MANAGER_FACE_COLOR.PINK]: "text-manager-face-pink",
  [MANAGER_FACE_COLOR.PURPLE]: "text-manager-face-purple",
  [MANAGER_FACE_COLOR.PEACH]: "text-manager-face-peach",
  [MANAGER_FACE_COLOR.RED]: "text-manager-face-red",
  [MANAGER_FACE_COLOR.ORANGE]: "text-manager-face-orange",
  [MANAGER_FACE_COLOR.TEAL]: "text-manager-face-teal",
  [MANAGER_FACE_COLOR.GRAY]: "text-manager-face-gray",
} as const satisfies Record<ManagerFaceColor, string>;

const SEAT_CLASS = {
  [MANAGER_FACE_SIZE.ROW]: "size-manager-face-row",
  [MANAGER_FACE_SIZE.MESSAGE]: "size-manager-face-message",
  [MANAGER_FACE_SIZE.HEADER]: "size-manager-face-header",
  [MANAGER_FACE_SIZE.WORDS]: "size-words-glyph",
  [MANAGER_FACE_SIZE.FILL]: "size-full",
} as const satisfies Record<ManagerFaceSize, string>;

const WORKING_SEATS: ReadonlySet<ManagerFaceSize> = new Set([
  MANAGER_FACE_SIZE.ROW,
  MANAGER_FACE_SIZE.MESSAGE,
]);

function faceDrawing(face: ManagerFaceValue, working: boolean, maskId: string): ReactNode {
  const fill = FILL_CLASS[face.color];

  if (face.emoji !== undefined) {
    return (
      <span
        className={`ui-manager-face-disc flex size-full items-center justify-center overflow-hidden rounded-disc bg-current ${fill}`}
      >
        <span className="ui-manager-face-emoji font-emoji text-foreground">{face.emoji}</span>
      </span>
    );
  }

  if (face.glyph !== undefined) {
    return (
      <span className="ui-manager-face-glyph flex size-full items-center justify-center">
        <NamedGlyph glyph={face.glyph} color={MANAGER_FACE_GLYPH_INK[face.color]} />
      </span>
    );
  }

  const { Drawing, viewBox } = CHARACTER[face.character];

  return (
    <Drawing
      className={`ui-manager-face-body block size-full ${fill}`}
      mood={working ? MOOD.WORKING : MOOD.RESTING}
      color="currentColor"
      size="100%"
      viewBox={viewBox}
      uniqueId={maskId}
      focusable="false"
    />
  );
}

function WorkingBadge(): React.JSX.Element {
  return (
    <span className="ui-manager-face-working">
      <WorkingMark />
    </span>
  );
}

export function ManagerFace({
  face,
  size,
  working: asked = false,
}: {
  face: ManagerFaceValue;
  size: ManagerFaceSize;
  working?: boolean | undefined;
}): React.JSX.Element {
  const maskId = useId().replace(/[^\w-]/g, "");
  const showsWork = useFacesShowWork();
  const working = asked && showsWork;

  return (
    <span
      className={`ui-manager-face relative inline-flex flex-none ${SEAT_CLASS[size]}`}
      data-size={size}
      aria-hidden="true"
    >
      {faceDrawing(drawableManagerFace(face), working, maskId)}
      {working && WORKING_SEATS.has(size) ? <WorkingBadge /> : null}
    </span>
  );
}

export function ManagerFaceNewSeat({ size }: { size: ManagerFaceSize }): React.JSX.Element {
  return (
    <span
      className={`ui-manager-face-new inline-flex flex-none items-center justify-center text-muted-foreground [&>svg]:max-h-full [&>svg]:max-w-full ${SEAT_CLASS[size]}`}
      data-size={size}
      aria-hidden="true"
    >
      <GLYPH.ADD />
    </span>
  );
}
