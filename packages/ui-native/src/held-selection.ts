import { useState } from "react";
import { type HeldPick, heldPickStanding } from "./held-selection-model.js";

interface PickerSelection<Value> {
  readonly selection: Value;
  readonly onSelectionChange: (picked: Value) => void;
}

export function useHeldSelection<Value>(
  selection: Value,
  onSelectionChange: (picked: Value) => void,
): PickerSelection<Value> {
  const [held, setHeld] = useState<HeldPick<Value> | null>(null);
  const standing = heldPickStanding(held, selection);

  if (standing !== held) setHeld(standing);

  return {
    selection: standing === null ? selection : standing.picked,
    onSelectionChange: (picked) => {
      setHeld({ picked, from: selection });
      onSelectionChange(picked);
    },
  };
}
