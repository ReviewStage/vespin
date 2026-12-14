import { useWindowDimensions } from "react-native";
import { type RowInset, rowInsetForWidth } from "./layout-margin-model.js";

export { type RowInset, rowInsetForWidth };

export function useRowInset(): RowInset {
  const { width } = useWindowDimensions();

  return rowInsetForWidth(width);
}
