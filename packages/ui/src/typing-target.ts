import type { KeyboardEvent as ReactKeyboardEvent } from "react";

const TYPED_FIELDS =
  "textarea, select, input:not([type=range], [type=checkbox], [type=radio], [type=button], [type=submit], [type=reset], [type=color], [type=file], [type=image])";

function isTypingTarget(target: EventTarget | undefined): boolean {
  return (
    target instanceof HTMLElement && (target.isContentEditable || target.matches(TYPED_FIELDS))
  );
}

export function isTypingKey(event: ReactKeyboardEvent | KeyboardEvent): boolean {
  const native = "nativeEvent" in event ? event.nativeEvent : event;

  return isTypingTarget(native.composedPath()[0] ?? event.target ?? undefined);
}
