import { MARK_SIZE, SPACE } from "./tokens/space.js";
import { ACCESSIBILITY_SCALE, LINE_HEIGHT_SCALE, ROLE_SIZE } from "./tokens/type.js";

export const CALL_DOCK_EDGE = SPACE.S2;

const GAP = SPACE.S2;

const ROUND_MARGINS = SPACE.S3;

function lineHeight(size: number, fontScale: number): number {
  return Math.ceil(size * LINE_HEIGHT_SCALE * fontScale);
}

export interface CallDockScales {
  readonly fontScale: number;
  readonly markScale: number;
}

export interface CallDockLayout {
  readonly height: number;
  readonly name: number;
  readonly line: number;
  readonly lineTop: number;
  readonly press: number;
  readonly stacked: boolean;
  readonly whoTop: number;
}

export function callDockLayout(
  seated: boolean,
  { fontScale, markScale }: CallDockScales,
): CallDockLayout {
  const press = MARK_SIZE.ROUND_BUTTON * markScale + ROUND_MARGINS;
  const name = lineHeight(ROLE_SIZE.ROW_TITLE, fontScale);
  const line = lineHeight(ROLE_SIZE.ROW_LINE, fontScale);
  const stacked = seated && fontScale > ACCESSIBILITY_SCALE;
  const rows = stacked ? press + press : press;
  const inside = seated ? line + GAP + rows : Math.max(press, name + line);

  return {
    height: Math.ceil(CALL_DOCK_EDGE + inside + CALL_DOCK_EDGE),
    name,
    line,
    lineTop: seated ? CALL_DOCK_EDGE : CALL_DOCK_EDGE + (inside - name - line) / 2 + name,
    press,
    stacked,
    whoTop: CALL_DOCK_EDGE + line + GAP,
  };
}
