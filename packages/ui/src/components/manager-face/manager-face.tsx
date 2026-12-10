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
import { LOOP_FRAMES, useLoopFramesLoaded } from "../motion/loop-frames.js";
import { MANAGER_FACE_CHARACTER_DRAWING as CHARACTER } from "./manager-face-characters.js";

export const MANAGER_FACE_SIZE = {
  ROW: "row",
  MESSAGE: "message",
  WORDS: "words",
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
  [MANAGER_FACE_SIZE.WORDS]: "size-words-glyph",
} as const satisfies Record<ManagerFaceSize, string>;

const TYPING_SEATS: ReadonlySet<ManagerFaceSize> = new Set([
  MANAGER_FACE_SIZE.ROW,
  MANAGER_FACE_SIZE.MESSAGE,
]);

const TYPING_DOTS = ["first", "second", "third"] as const;

function faceDrawing(face: ManagerFaceValue, working: boolean, maskId: string): ReactNode {
  const fill = FILL_CLASS[face.color];

  if (face.emoji !== undefined) {
    return (
      <span
        className={`ui-manager-face-disc flex size-full items-center justify-center rounded-disc bg-current ${fill}`}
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

function TypingDots(): React.JSX.Element {
  const framesLoaded = useLoopFramesLoaded(LOOP_FRAMES.TYPING_DOTS);

  return (
    <span className="ui-manager-face-typing" data-frames-loaded={framesLoaded || undefined}>
      {TYPING_DOTS.map((dot) => (
        <span key={dot} />
      ))}
    </span>
  );
}

export function ManagerFace({
  face,
  size,
  working = false,
}: {
  face: ManagerFaceValue;
  size: ManagerFaceSize;
  working?: boolean | undefined;
}): React.JSX.Element {
  const maskId = useId().replace(/[^\w-]/g, "");

  return (
    <span
      className={`ui-manager-face relative inline-flex flex-none ${SEAT_CLASS[size]}`}
      data-size={size}
      aria-hidden="true"
    >
      {faceDrawing(drawableManagerFace(face), working, maskId)}
      {working && TYPING_SEATS.has(size) ? <TypingDots /> : null}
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
