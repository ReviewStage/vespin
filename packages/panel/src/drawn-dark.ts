import { drawnDark, onDrawnThemeChange } from "@repo/ui/appearance";
import { useSyncExternalStore } from "react";

export function useDrawnDark(): boolean {
  return useSyncExternalStore(onDrawnThemeChange, drawnDark, drawnDark);
}
