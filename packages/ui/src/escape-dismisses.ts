import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { isComposingKey } from "./composing-key.js";

export const KEY_LAYERS = '[role="menu"], [role="dialog"], [role="alertdialog"]';

export function escapeDismisses(event: ReactKeyboardEvent | KeyboardEvent): boolean {
  if (event.key !== "Escape" || event.defaultPrevented || isComposingKey(event)) return false;

  return !(event.target instanceof Element && event.target.closest(KEY_LAYERS) !== null);
}
