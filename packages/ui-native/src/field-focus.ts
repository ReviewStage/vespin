import type { TextFieldRef } from "@expo/ui/swift-ui";
import { type RefObject, useEffect, useRef } from "react";

const RELEASE_TIMEOUT_MS = 300;

const focused = new Set<TextFieldRef>();

export function noteFieldFocus(field: TextFieldRef, holds: boolean): void {
  if (holds) focused.add(field);
  else focused.delete(field);
}

export function useTrackedField(): RefObject<TextFieldRef | null> {
  const field = useRef<TextFieldRef>(null);

  useEffect(() => {
    const drawn = field.current;

    return () => {
      if (drawn !== null) focused.delete(drawn);
    };
  }, []);

  return field;
}

export async function releaseFields(): Promise<void> {
  const holding = [...focused];

  if (holding.length === 0) return;
  focused.clear();
  const released = Promise.allSettled(holding.map((field) => field.blur()));
  const timeout = new Promise<void>((settled) => setTimeout(settled, RELEASE_TIMEOUT_MS));
  await Promise.race([released, timeout]);
  await new Promise<void>((settled) => requestAnimationFrame(() => settled()));
}
