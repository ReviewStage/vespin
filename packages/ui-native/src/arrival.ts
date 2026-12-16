import { useState } from "react";
import { arrivalValue } from "./arrival-model.js";

export function useArrivalValue(value: number, empty: number): number {
  const [first, setFirst] = useState<number | undefined>(undefined);
  const settled = first ?? (value === empty ? undefined : value);

  if (settled !== first) setFirst(settled);

  return arrivalValue(value, empty, settled);
}
