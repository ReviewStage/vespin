import type { KeyField } from "@repo/ui-native";
import { AppState, Keyboard } from "react-native";

export const KEYBOARD_WAIT_MS = 5000;

export interface KeyboardOpen {
  readonly at: number;
  readonly ms: number;
  readonly field: KeyField;
}

interface PendingOpen {
  readonly field: KeyField;
  readonly stop: () => void;
}

export function keyboardOpens(opened: (open: KeyboardOpen) => void) {
  let pending: PendingOpen | undefined;

  const drop = () => {
    pending?.stop();
    pending = undefined;
  };

  return (focused: boolean, at: number, field: KeyField): void => {
    if (!focused) {
      if (pending?.field === field) drop();

      return;
    }

    drop();

    if (Keyboard.isVisible()) return;

    const shown = Keyboard.addListener("keyboardDidShow", () => {
      drop();
      opened({ at, ms: performance.now() - at, field });
    });

    const away = AppState.addEventListener("change", (next) => {
      if (next === "background") drop();
    });

    const timer = setTimeout(drop, KEYBOARD_WAIT_MS);

    pending = {
      field,
      stop: () => {
        shown.remove();
        away.remove();
        clearTimeout(timer);
      },
    };
  };
}
