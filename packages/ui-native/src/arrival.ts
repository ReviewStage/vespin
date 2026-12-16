import { useState } from "react";
import { arrivalValue, firstArrival } from "./arrival-model.js";

export function useArrivalValue(value: number, empty: number): number {
  const [first, setFirst] = useState<number | undefined>(undefined);
  const settled = firstArrival(first, value, empty);

  if (settled !== first) setFirst(settled);

  return arrivalValue(value, empty, settled);
}
