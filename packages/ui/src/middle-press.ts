import type { MouseEvent } from "react";

const MIDDLE_BUTTON = 1;

export function preventFocusMove(event: MouseEvent<Element>): void {
  event.preventDefault();
}

export function middlePressOf<Target extends Element>(
  press: (event: MouseEvent<Target>) => void,
): (event: MouseEvent<Target>) => void {
  return (event) => {
    if (event.button === MIDDLE_BUTTON) press(event);
  };
}

interface MiddleOpensTab<Target extends Element> {
  readonly onMouseDown: ((event: MouseEvent<Target>) => void) | undefined;
  readonly onAuxClick: ((event: MouseEvent<Target>) => void) | undefined;
}

export function middleOpensTab<Target extends Element>(
  openInTab: (() => void) | undefined,
  down?: ((event: MouseEvent<Target>) => void) | undefined,
): MiddleOpensTab<Target> {
  if (openInTab === undefined) return { onMouseDown: down, onAuxClick: undefined };

  return {
    onMouseDown: (event) => {
      if (event.button === MIDDLE_BUTTON) event.preventDefault();
      down?.(event);
    },
    onAuxClick: middlePressOf(openInTab),
  };
}
