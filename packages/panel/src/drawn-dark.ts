import { drawnDark, onDrawnThemeChange } from "@repo/ui/appearance";
import { useSyncExternalStore } from "react";

function onFlip(changed: () => void): () => void {
  return onDrawnThemeChange(changed);
}

function darkNow(): boolean {
  return drawnDark();
}

export function useDrawnDark(): boolean {
  return useSyncExternalStore(onFlip, darkNow, darkNow);
}
