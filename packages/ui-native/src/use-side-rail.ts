import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useWindowSizeClass } from "./use-window-size-class.js";
import { standsSideRail } from "./window-size-class.js";

export function useSideRail(): boolean {
  const { left, right } = useSafeAreaInsets();

  return standsSideRail(useWindowSizeClass(), { left, right });
}
