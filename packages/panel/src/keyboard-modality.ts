import { useEffect } from "react";

const CARET_INPUTS: ReadonlySet<string> = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
]);

function holdsCaret(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return true;

  if (target instanceof HTMLInputElement) return CARET_INPUTS.has(target.type);

  return target instanceof HTMLElement && target.isContentEditable;
}

function movesFocus(event: {
  readonly key: string | undefined;
  readonly target: EventTarget | null;
}): boolean {
  if (event.key === undefined) return false;

  if (event.key === "Tab") return true;

  return event.key.startsWith("Arrow") && !holdsCaret(event.target);
}

export function useKeyboardModality(): void {
  useEffect(() => {
    const root = document.documentElement;

    const keyboardMoved = (event: KeyboardEvent) => {
      if (!movesFocus(event)) return;
      root.dataset.keyboard = "true";
    };

    const pointerUsed = () => {
      delete root.dataset.keyboard;
    };

    window.addEventListener("keydown", keyboardMoved, true);
    window.addEventListener("pointerdown", pointerUsed, true);

    return () => {
      window.removeEventListener("keydown", keyboardMoved, true);
      window.removeEventListener("pointerdown", pointerUsed, true);
    };
  }, []);
}
