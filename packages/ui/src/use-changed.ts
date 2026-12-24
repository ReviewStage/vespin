import { useState } from "react";

export function useChanged(value: string | number | boolean): boolean {
  const [seen, setSeen] = useState({ value, changed: false });

  if (seen.value === value) return seen.changed;
  setSeen({ value, changed: true });

  return true;
}
