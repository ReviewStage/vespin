import type { KeyboardEvent as ReactKeyboardEvent } from "react";

const TYPED_FIELDS = "input, textarea, select";

export function isTypingTarget(target: EventTarget | null | undefined): boolean {
  return (
    target instanceof HTMLElement && (target.isContentEditable || target.matches(TYPED_FIELDS))
  );
}

export function isTypingKey(event: ReactKeyboardEvent | KeyboardEvent): boolean {
  const native = "nativeEvent" in event ? event.nativeEvent : event;

  return isTypingTarget(native.composedPath()[0] ?? event.target);
}
