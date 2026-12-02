// use-side-rail.ts -- whether the window stands the system's bars as a rail down one side, as the folded iPhone Duo's, live across a fold.

import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useWindowSizeClass } from "./use-window-size-class.js";
import { standsSideRail } from "./window-size-class.js";

/**
 * Whether the window stands a rail down one side (`standsSideRail`), where a
 * bar folded into the rail draws its own buttons and menus but drops an item
 * that hosts a view, so a bar's menu stands as its own there
 * (`apps/mobile/src/stack-bar-menu.tsx`).
 */
export function useSideRail(): boolean {
  const { left, right } = useSafeAreaInsets();

  return standsSideRail(useWindowSizeClass(), { left, right });
}
