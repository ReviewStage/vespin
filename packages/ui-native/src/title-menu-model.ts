import { LAYOUT_SIZE } from "./tokens/space.js";

export function titleMenuWidth(
  windowWidth: number,
  insets: { readonly left: number; readonly right: number },
  rail: boolean,
): number {
  const safeWidth = windowWidth - insets.left - insets.right;
  const reserve = rail ? LAYOUT_SIZE.TITLE_MENU.RAIL_RESERVE : LAYOUT_SIZE.TITLE_MENU.BAR_RESERVE;
  const available = Math.max(LAYOUT_SIZE.TITLE_MENU.WIDTH, Math.floor(safeWidth - reserve));

  return Math.min(LAYOUT_SIZE.TITLE_MENU.MAX_WIDTH, available);
}
