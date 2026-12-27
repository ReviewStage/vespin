import { useWindowDimensions } from "react-native";
import { heightClass, WINDOW_SIZE_CLASS } from "./window-size-class.js";

export function useShortWindow(): boolean {
  return heightClass(useWindowDimensions().height) === WINDOW_SIZE_CLASS.COMPACT;
}
