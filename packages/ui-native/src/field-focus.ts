import type { SecureFieldRef, TextFieldRef } from "@expo/ui/swift-ui";
import { type RefObject, useEffect, useRef } from "react";

const RELEASE_TIMEOUT_MS = 300;

type FieldRef = TextFieldRef | SecureFieldRef;

const focused = new Set<FieldRef>();

const secrets = new Set<SecureFieldRef>();

export function noteFieldFocus(field: FieldRef, holds: boolean): void {
  if (holds) focused.add(field);
  else focused.delete(field);
}

export function useTrackedField<Field extends FieldRef = TextFieldRef>(): RefObject<Field | null> {
  const field = useRef<Field>(null);

  useEffect(() => {
    const drawn = field.current;

    return () => {
      if (drawn !== null) focused.delete(drawn);
    };
  }, []);

  return field;
}

export function useTrackedSecret(): RefObject<SecureFieldRef | null> {
  const field = useTrackedField<SecureFieldRef>();

  useEffect(() => {
    const drawn = field.current;

    if (drawn === null) return;
    secrets.add(drawn);

    return () => void secrets.delete(drawn);
  }, [field]);

  return field;
}

async function settle(asked: readonly Promise<void>[]): Promise<void> {
  if (asked.length === 0) return;
  const timeout = new Promise<void>((settled) => setTimeout(settled, RELEASE_TIMEOUT_MS));
  await Promise.race([Promise.allSettled(asked), timeout]);
  await new Promise<void>((settled) => requestAnimationFrame(() => settled()));
}

function blurFocused(): readonly Promise<void>[] {
  const holding = [...focused];
  focused.clear();

  return holding.map((field) => field.blur());
}

export function fieldsStand(): boolean {
  return secrets.size > 0 || focused.size > 0;
}

export function releaseFields(): Promise<void> {
  return settle(blurFocused());
}

export function emptySecretsAndRelease(): Promise<void> {
  return settle([...[...secrets].map((field) => field.clear()), ...blurFocused()]);
}
