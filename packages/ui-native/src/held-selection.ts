// held-selection.ts -- the selection every `@expo/ui` Picker of this package is handed, so a draw still carrying the caller's old value never snaps a tap's pick back.

import { useState } from "react";
import { type HeldPick, heldPickStanding } from "./held-selection-model.js";

/** What a Picker reads its selection from and hands a tap's pick to. */
interface PickerSelection<Value> {
  readonly selection: Value;
  readonly onSelectionChange: (picked: Value) => void;
}

/**
 * A controlled Picker's `selection` and `onSelectionChange`, the pick a tap
 * made held until the caller's own value moves off the one it stood at.
 * Note that `@expo/ui`'s PickerView sets its own selection to every new
 * value it is handed, so a draw carrying the caller's old value after the
 * tap, such as one landing before the caller's state took the pick, or a
 * read that has not caught up with it yet, turned the control back to what
 * it showed before (Activity's scopes, Dec 1, 2026).
 */
export function useHeldSelection<Value>(
  selection: Value,
  onSelectionChange: (picked: Value) => void,
): PickerSelection<Value> {
  const [held, setHeld] = useState<HeldPick<Value> | null>(null);
  const standing = heldPickStanding(held, selection);

  // Note that a pick the caller answered is dropped as this draw runs, as React adjusts state from a prop, so a later return to the value it stood at draws as it is.
  if (standing !== held) setHeld(standing);

  return {
    selection: standing === null ? selection : standing.picked,
    onSelectionChange: (picked) => {
      setHeld({ picked, from: selection });
      onSelectionChange(picked);
    },
  };
}
