import { type ReactNode, useCallback } from "react";
import { LINE_BOTTOM_CLASS, LINE_TOP_CLASS, watchSelected } from "./selected-fill-watch.js";

export const SELECTED_FILL_CLASS =
  "not-forced-colors:data-selected:rounded-none not-forced-colors:data-selected:bg-selection not-forced-colors:data-selected:pt-[var(--ui-selected-rise)] not-forced-colors:data-selected:pb-[var(--ui-selected-drop)] not-forced-colors:data-selected:selection:bg-transparent";

export function SelectedFillEdges(): ReactNode {
  return (
    <>
      <span className={`${LINE_TOP_CLASS} inline-block h-0 w-0 align-top`} />
      <span className={`${LINE_BOTTOM_CLASS} inline-block h-0 w-0 align-bottom`} />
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
