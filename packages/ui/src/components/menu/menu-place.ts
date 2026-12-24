import { visibleViewport } from "../../visible-viewport.js";

export const MENU_MARGIN = 8;

const LEAST_ROOM = 120;

const NARROW_INDENT = 16;

export const MENU_SIDE = {
  TOP: "top",
  BOTTOM: "bottom",
  LEFT: "left",
  RIGHT: "right",
} as const;

export type MenuSide = (typeof MENU_SIDE)[keyof typeof MENU_SIDE];

export const MENU_ALIGN = {
  START: "start",
  END: "end",
} as const;

export type MenuAlign = (typeof MENU_ALIGN)[keyof typeof MENU_ALIGN];

const FLIP = {
  [MENU_SIDE.TOP]: MENU_SIDE.BOTTOM,
  [MENU_SIDE.BOTTOM]: MENU_SIDE.TOP,
  [MENU_SIDE.LEFT]: MENU_SIDE.RIGHT,
  [MENU_SIDE.RIGHT]: MENU_SIDE.LEFT,
} as const satisfies Record<MenuSide, MenuSide>;

export interface SeenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function seenRect(): SeenRect {
  const seen = visibleViewport();
  let bottom = seen.bottom;

  for (const bar of document.querySelectorAll("[data-menu-keeps-clear]")) {
    const box = bar.getBoundingClientRect();

    if (box.height === 0 || bar.closest("[inert]") !== null) continue;

    if (box.top > (seen.top + seen.bottom) / 2 && box.top < bottom) bottom = box.top;
  }

  return { x: seen.left, y: seen.top, width: seen.right - seen.left, height: bottom - seen.top };
}

export function place(
  el: HTMLElement,
  r: DOMRect,
  side: MenuSide,
  align: MenuAlign,
  gap: number,
  seen: SeenRect,
): void {
  const pad = MENU_MARGIN;

  const edge = {
    top: seen.y + pad,
    left: seen.x + pad,
    right: seen.x + seen.width - pad,
    bottom: seen.y + seen.height - pad,
  };

  el.style.maxHeight = "";
  const w = el.offsetWidth;
  const h = el.offsetHeight;

  const room = {
    bottom: edge.bottom - r.bottom - gap,
    top: r.top - gap - edge.top,
    right: edge.right - r.right - gap,
    left: r.left - gap - edge.left,
  };

  let s = side;
  let a = align;
  let top: number;
  let left: number;

  if (s === MENU_SIDE.TOP || s === MENU_SIDE.BOTTOM) {
    const beside = a === MENU_ALIGN.END ? MENU_SIDE.LEFT : MENU_SIDE.RIGHT;

    if (r.height > 0 && Math.max(room.top, room.bottom) < h && room[beside] >= w) s = beside;
  }

  const vertical = s === MENU_SIDE.TOP || s === MENU_SIDE.BOTTOM;

  if (room[s] < (vertical ? h : w) && room[FLIP[s]] > room[s]) s = FLIP[s];

  if (!vertical && room[s] < w) {
    s = MENU_SIDE.BOTTOM;
    top = r.bottom - 2;
    left = Math.min(Math.max(edge.left, r.left + NARROW_INDENT), edge.right - w);
    el.style.maxHeight = `${Math.max(LEAST_ROOM, edge.bottom - top)}px`;
  } else if (vertical) {
    const fit = Math.min(h, Math.max(LEAST_ROOM, room[s]));
    top = s === MENU_SIDE.BOTTOM ? r.bottom + gap : r.top - gap - fit;
    left = a === MENU_ALIGN.START ? r.left : r.right - w;

    if (a === MENU_ALIGN.START && left + w > edge.right && r.right - w >= edge.left) {
      a = MENU_ALIGN.END;
      left = r.right - w;
    } else if (a === MENU_ALIGN.END && left < edge.left && r.left + w <= edge.right) {
      a = MENU_ALIGN.START;
      left = r.left;
    }

    left = Math.min(Math.max(edge.left, left), edge.right - w);

    if (h > fit) el.style.maxHeight = `${fit}px`;
  } else {
    left = s === MENU_SIDE.RIGHT ? r.right + gap : r.left - gap - w;
    top = Math.max(edge.top, Math.min(r.top, edge.bottom - h));

    if (h > edge.bottom - edge.top) el.style.maxHeight = `${edge.bottom - edge.top}px`;
  }

  el.style.top = `${Math.round(top)}px`;
  el.style.left = `${Math.round(left)}px`;
  el.dataset.side = s;
  el.dataset.align = a;
}
