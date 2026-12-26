import { linkAddressOf } from "./link-address.js";

export interface ContextMenuProps {
  onContextMenu: (event: React.MouseEvent<HTMLElement>) => void;
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  onTouchEnd: (event: React.TouchEvent<HTMLElement>) => void;
  "data-long-press": "";
}

export const NO_CONTEXT_MENU = {
  "data-no-context-menu": "",
  onContextMenu: (event: React.MouseEvent<HTMLElement>) => event.stopPropagation(),
} as const;

export interface ContextMenuCarrier<T extends HTMLElement> {
  onContextMenu?: React.MouseEventHandler<T> | undefined;
  onPointerDown?: React.PointerEventHandler<T> | undefined;
  onTouchEnd?: React.TouchEventHandler<T> | undefined;
}

function heardBoth<E>(
  own: ((event: E) => void) | undefined,
  menu: ((event: E) => void) | undefined,
): ((event: E) => void) | undefined {
  if (own === undefined || menu === undefined) return own ?? menu;

  return (event) => {
    own(event);
    menu(event);
  };
}

export function withContextMenu<T extends HTMLElement>(
  contextMenu: ContextMenuProps | undefined,
  own: ContextMenuCarrier<T>,
): ContextMenuCarrier<T> & { "data-long-press"?: "" } {
  if (contextMenu === undefined) return own;

  return {
    "data-long-press": contextMenu["data-long-press"],
    onContextMenu: heardBoth(own.onContextMenu, contextMenu.onContextMenu),
    onPointerDown: heardBoth(own.onPointerDown, contextMenu.onPointerDown),
    onTouchEnd: heardBoth(own.onTouchEnd, contextMenu.onTouchEnd),
  };
}

const SYSTEM_MENU_MEDIA = "img";

const PRESS_SLOP = 2;

interface PressedPoint {
  readonly x: number;
  readonly y: number;
  readonly selected: boolean;
}

const PRESSED_AT = new WeakMap<Element, PressedPoint>();

function linkInside(
  target: EventTarget,
  carrier: Element,
  opensLink: (href: string) => boolean,
): boolean {
  for (let at = target instanceof Element ? target : null; at !== null && at !== carrier; ) {
    const href =
      at instanceof HTMLAnchorElement && at.hasAttribute("href") ? at.href : linkAddressOf(at);

    if (href !== undefined) return opensLink(href);
    at = at.parentElement;
  }

  return false;
}

function mediaInside(target: EventTarget, carrier: Element): boolean {
  const media = target instanceof Element ? target.closest(SYSTEM_MENU_MEDIA) : null;

  return media !== null && media !== carrier && carrier.contains(media);
}

function selectedAt(x: number, y: number): boolean {
  const selection = typeof document === "undefined" ? null : document.getSelection();

  if (selection === null || selection.isCollapsed) return false;

  for (let index = 0; index < selection.rangeCount; index += 1) {
    for (const rect of selection.getRangeAt(index).getClientRects()) {
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return true;
    }
  }

  return false;
}

function pressedOnSelection(carrier: Element, x: number, y: number): boolean {
  const pressed = PRESSED_AT.get(carrier);
  PRESSED_AT.delete(carrier);

  if (pressed === undefined || !pressed.selected) return false;

  return Math.abs(pressed.x - x) <= PRESS_SLOP && Math.abs(pressed.y - y) <= PRESS_SLOP;
}

function keyed(event: React.MouseEvent): boolean {
  return event.clientX === 0 && event.clientY === 0;
}

export function yieldingToInner(
  contextMenu: ContextMenuProps | undefined,
  opensLink: (href: string) => boolean,
): ContextMenuProps | undefined {
  if (contextMenu === undefined) return undefined;

  return {
    "data-long-press": contextMenu["data-long-press"],
    onContextMenu: (event) => {
      const carrier = event.currentTarget;

      const onSelection =
        !keyed(event) && pressedOnSelection(carrier, event.clientX, event.clientY);

      if (event.defaultPrevented || onSelection) return;

      if (linkInside(event.target, carrier, opensLink) || mediaInside(event.target, carrier))
        return;
      contextMenu.onContextMenu(event);
    },
    onPointerDown: (event) => {
      const carrier = event.currentTarget;
      const selected = selectedAt(event.clientX, event.clientY);
      PRESSED_AT.set(carrier, { x: event.clientX, y: event.clientY, selected });

      if (
        selected ||
        linkInside(event.target, carrier, opensLink) ||
        mediaInside(event.target, carrier)
      ) {
        return;
      }

      contextMenu.onPointerDown(event);
    },
    onTouchEnd: contextMenu.onTouchEnd,
  };
}
