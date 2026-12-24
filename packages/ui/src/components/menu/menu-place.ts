import { visibleViewport } from "../../visible-viewport.js";

export const MENU_ALIGN = {
  START: "start",
  END: "end",
} as const;

export type MenuAlign = (typeof MENU_ALIGN)[keyof typeof MENU_ALIGN];

const MENU_GROW = {
  DOWN: "down",
  UP: "up",
} as const;

type MenuGrow = (typeof MENU_GROW)[keyof typeof MENU_GROW];

export const MENU_MARGIN = 8;

export const MENU_INSET = 5;

export const MENU_DROP = 6;

export const SUBMENU_GAP = 4;

export interface MenuPlacement {
  x: number;
  y: number;
  align: MenuAlign;
  grow?: MenuGrow;
  button?: ButtonBox;
}

export const MENU_START = {
  FIRST: "first",
  MENU: "menu",
} as const;

type MenuStart = (typeof MENU_START)[keyof typeof MENU_START];

export interface OpenMenu {
  placement: MenuPlacement;
  opener: HTMLElement;
  start: MenuStart;
}

export const MENU_KEEPS_CLEAR = { "data-menu-keeps-clear": "" } as const;

const MENU_LAYER = {
  WINDOW: "window",
  DIALOG: "dialog",
} as const;

export type MenuLayer = (typeof MENU_LAYER)[keyof typeof MENU_LAYER];

export function layerOf(opener: HTMLElement): MenuLayer {
  return opener.closest('[aria-modal="true"]') === null ? MENU_LAYER.WINDOW : MENU_LAYER.DIALOG;
}

interface ButtonBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function spanOf(bounds: DOMRect): ButtonBox {
  return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom };
}

export function dropBelow(button: HTMLElement): MenuPlacement {
  const bounds = button.getBoundingClientRect();

  return {
    x: bounds.right,
    y: bounds.bottom + MENU_DROP,
    align: MENU_ALIGN.END,
    button: spanOf(bounds),
  };
}

export function dropBelowStart(button: HTMLElement): MenuPlacement {
  const bounds = button.getBoundingClientRect();

  return {
    x: bounds.left,
    y: bounds.bottom + MENU_DROP,
    align: MENU_ALIGN.START,
    button: spanOf(bounds),
  };
}

export function riseAbove(button: HTMLElement): MenuPlacement {
  const bounds = button.getBoundingClientRect();

  return {
    x: bounds.left,
    y: bounds.top - MENU_DROP,
    align: MENU_ALIGN.START,
    grow: MENU_GROW.UP,
    button: spanOf(bounds),
  };
}

export function riseAboveEnd(button: HTMLElement): MenuPlacement {
  const bounds = button.getBoundingClientRect();

  return {
    x: bounds.right,
    y: bounds.top - MENU_DROP,
    align: MENU_ALIGN.END,
    grow: MENU_GROW.UP,
    button: spanOf(bounds),
  };
}

export function atPointer(
  event: React.MouseEvent<HTMLElement>,
  place: (element: HTMLElement) => MenuPlacement = dropBelowStart,
): MenuPlacement {
  if (event.clientX === 0 && event.clientY === 0) return place(event.currentTarget);

  return { x: event.clientX, y: event.clientY, align: MENU_ALIGN.START };
}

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
