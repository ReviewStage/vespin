import { type ReactNode, useCallback } from "react";
import { LINE_BOTTOM_CLASS, LINE_TOP_CLASS, watchSelected } from "./selected-fill-watch.js";

export const SELECTED_FILL_CLASS = [
  "ui-selected-fill",
  "not-forced-colors:not-supports-[-webkit-backdrop-filter:none]:data-selected:rounded-none",
  "not-forced-colors:not-supports-[-webkit-backdrop-filter:none]:data-selected:bg-selection",
  "not-forced-colors:not-supports-[-webkit-backdrop-filter:none]:data-selected:pt-[var(--ui-selected-rise)]",
  "not-forced-colors:not-supports-[-webkit-backdrop-filter:none]:data-selected:pb-[var(--ui-selected-drop)]",
  "not-forced-colors:not-supports-[-webkit-backdrop-filter:none]:data-selected:selection:bg-transparent",
].join(" ");

const EDGE = "hidden not-supports-[-webkit-backdrop-filter:none]:inline [font-size:0] leading-0";

export function SelectedFillEdges(): ReactNode {
  return (
    <>
      <span className={`${LINE_TOP_CLASS} ${EDGE} align-top`} />
      <span className={`${LINE_BOTTOM_CLASS} ${EDGE} align-bottom`} />
    </>
  );
}

export function useSelectedFill(
  active: boolean,
  own: (element: HTMLElement | null) => (() => void) | undefined,
): (element: HTMLElement | null) => (() => void) | undefined {
  return useCallback(
    (element: HTMLElement | null) => {
      const stopOwn = own(element);

      if (element === null || !active) return stopOwn;
      const stopWatching = watchSelected(element);

      return () => {
        stopWatching();

        if (stopOwn === undefined) own(null);
        else stopOwn();
      };
    },
    [active, own],
  );
}
