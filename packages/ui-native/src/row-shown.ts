import { useEffect } from "react";
import { useRowSight } from "./feed-rows.js";
import { useRecycledRowState } from "./recycled-row.js";

export function useRowShown(onShown: (() => void) | undefined): void {
  const [shown, show] = useRecycledRowState(false);
  useRowSight(onShown === undefined ? undefined : (sight) => show(sight.shown));

  useEffect(() => {
    if (shown) onShown?.();
  });
}
