import { useWindowDimensions } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { type RowInset, rowInsetForWidth } from "./layout-margin-model.js";
import { MARK_SIZE } from "./tokens/space.js";

export type { RowInset };

export function useRowInset(): RowInset {
  const { width } = useWindowDimensions();
  const railWidth = useScaledSize(MARK_SIZE.ROW_RAIL);

  return rowInsetForWidth(width, railWidth);
}
