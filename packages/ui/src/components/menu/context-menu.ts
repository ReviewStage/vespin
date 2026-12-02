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
