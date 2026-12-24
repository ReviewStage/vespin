import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRef } from "react";
import { isComposingKey } from "../../composing-key.js";
import { isTypingKey } from "../../typing-target.js";
import { ROVING_ORIENTATION, rovingStep } from "../roving-keys/roving-keys.js";

export interface ComboboxFieldProps {
  readonly role: "combobox";
  readonly "aria-expanded": boolean;
  readonly "aria-controls": string | undefined;
  readonly "aria-autocomplete": "list";
  readonly "aria-activedescendant": string | undefined;
  readonly autoComplete: "off";
}

export type ComboboxKey = ReactKeyboardEvent<HTMLElement> | KeyboardEvent;

export interface ComboboxField {
  readonly field: ComboboxFieldProps;
  readonly onKeyDown: (event: ComboboxKey) => boolean;
}

function steppedTo(
  key: string,
  at: number,
  count: number,
  skipped: ((index: number) => boolean) | undefined,
): number | undefined {
  const to = rovingStep(key, ROVING_ORIENTATION.VERTICAL, at, count, skipped);

  return to !== undefined && count === 0 ? 0 : to;
}

const TYPE_AHEAD_MS = 500;

interface TypedAhead {
  readonly words: string;
  readonly at: number;
}

const NOTHING_TYPED: TypedAhead = { words: "", at: Number.NEGATIVE_INFINITY };

function typedOnto(typed: TypedAhead, event: ComboboxKey): TypedAhead | undefined {
  if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return undefined;

  if (isTypingKey(event)) return undefined;
  const held = event.timeStamp - typed.at < TYPE_AHEAD_MS ? typed.words : "";

  return { words: held + event.key.toLowerCase(), at: event.timeStamp };
}

function aheadTo(
  typed: string,
  at: number,
  count: number,
  words: (index: number) => string | undefined,
  skipped: ((index: number) => boolean) | undefined,
): number | undefined {
  const [letter = ""] = typed;
  const sought = typed === letter.repeat(typed.length) ? letter : typed;
  const from = Math.max(at, 0) + (sought === letter && at >= 0 ? 1 : 0);

  for (let step = 0; step < count; step += 1) {
    const index = (from + step) % count;

    if (skipped?.(index) !== true && words(index)?.toLowerCase().startsWith(sought) === true)
      return index;
  }

  return undefined;
}

export function useComboboxField(input: {
  open: boolean;
  active: number;
  count: number;
  skipped?: ((index: number) => boolean) | undefined;
  words?: ((index: number) => string | undefined) | undefined;
  controls: string | undefined;
  activeId: string | undefined;
  onActiveChange: (index: number) => void;
  onChoose: (index: number) => void;
  onEnter?: (() => void) | undefined;
  onEscape?: (() => void) | undefined;
  onKey?: ((event: ComboboxKey) => void) | undefined;
}): ComboboxField {
  const { open, active, count } = input;
  const typed = useRef(NOTHING_TYPED);

  const typeAhead = (event: ComboboxKey): boolean => {
    if (!open || input.words === undefined) return false;
    const next = typedOnto(typed.current, event);

    if (next === undefined) return false;
    event.preventDefault();

    const to = aheadTo(next.words, active, count, input.words, input.skipped);

    if (event.key === " " && to === undefined) {
      typed.current = NOTHING_TYPED;
      input.onChoose(active);

      return true;
    }

    typed.current = next;

    if (to !== undefined) input.onActiveChange(to);

    return true;
  };

  const onKeyDown = (event: ComboboxKey): boolean => {
    const ime = isComposingKey(event);

    if (event.key === "Escape" && (open || ime)) event.stopPropagation();

    if (ime) return false;

    if (event.key.length > 1 && event.key !== "Shift") typed.current = NOTHING_TYPED;
    const moved = open ? steppedTo(event.key, active, count, input.skipped) : undefined;

    if (moved !== undefined) {
      event.preventDefault();
      input.onActiveChange(moved);

      return true;
    }

    if (open && event.key === "Escape") {
      event.preventDefault();
      input.onEscape?.();

      return true;
    }

    if (typeAhead(event)) return true;

    if (event.key !== "Enter") {
      input.onKey?.(event);

      return false;
    }

    event.preventDefault();

    if (open && !event.metaKey && !event.ctrlKey) input.onChoose(active);
    else input.onEnter?.();

    return true;
  };

  return {
    field: {
      role: "combobox",
      "aria-expanded": open,
      "aria-controls": open ? input.controls : undefined,
      "aria-autocomplete": "list",
      "aria-activedescendant": open ? input.activeId : undefined,
      autoComplete: "off",
    },
    onKeyDown,
  };
}
