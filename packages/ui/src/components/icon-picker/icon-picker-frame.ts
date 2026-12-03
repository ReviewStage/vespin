import { createContext, useContext } from "react";

interface IconPickerFrame {
  readonly band: HTMLElement | null;
  readonly scroller: HTMLElement | null;
}

const NO_FRAME: IconPickerFrame = { band: null, scroller: null };

export const IconPickerFrameContext = createContext<IconPickerFrame>(NO_FRAME);

export function useIconPickerFrame(): IconPickerFrame {
  return useContext(IconPickerFrameContext);
}

export function standGridStop(root: Element, choice: HTMLElement): void {
  for (const stop of root.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])')) {
    stop.tabIndex = -1;
  }

  choice.tabIndex = 0;
}
