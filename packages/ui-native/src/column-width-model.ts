import { ACCESSIBILITY_SCALE } from "./tokens/type.js";

export type ColumnWidth = {
  readonly min: number;
  readonly ideal: number;
  readonly max: number;
};

const PAGE_ROOM = 375;

const DIVIDER_SLACK = 15;

export const PAGE_LEAST_WIDTH = PAGE_ROOM - DIVIDER_SLACK;

export type Size = {
  readonly width: number;
  readonly height: number;
};

export function listColumnWidth(
  base: ColumnWidth,
  textScale: number,
  windowWidth: number,
  screen?: Size,
): ColumnWidth {
  const growth = textScale / ACCESSIBILITY_SCALE;
  const upright = screen === undefined ? windowWidth : Math.min(screen.width, screen.height);
  const room = Math.min(windowWidth, upright) - PAGE_ROOM;

  if (growth <= 1 || room <= base.ideal) return base;

  const ideal = Math.min(room, Math.round(base.ideal * growth));

  return { min: ideal, ideal, max: Math.max(ideal, Math.min(room, base.max * growth)) };
}
