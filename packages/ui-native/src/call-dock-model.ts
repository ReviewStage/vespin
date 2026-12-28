import { MARK_SIZE, SPACE } from "./tokens/space.js";
import { LINE_HEIGHT_SCALE, ROLE_SIZE } from "./tokens/type.js";

export const CALL_DOCK_GAP = SPACE.S2;

const EDGES = SPACE.S4;

const ROUND_MARGINS = SPACE.S3;

const LARGEST_MARK_SCALE = 2;

function lineHeight(size: number, fontScale: number): number {
  return size * LINE_HEIGHT_SCALE * fontScale;
}

export function callDockHeight(seated: boolean, fontScale: number): number {
  const markScale = Math.min(LARGEST_MARK_SCALE, Math.max(1, fontScale));
  const press = MARK_SIZE.ROUND_BUTTON * markScale + ROUND_MARGINS;
  const line = lineHeight(ROLE_SIZE.ROW_LINE, fontScale);

  const inside = seated
    ? line + CALL_DOCK_GAP + press
    : Math.max(press, lineHeight(ROLE_SIZE.ROW_TITLE, fontScale) + line);

  return Math.ceil(EDGES + inside);
}
