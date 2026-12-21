import { useScrollGeometryChange } from "@expo/ui/swift-ui/modifiers";
import { createContext, useContext, useEffect } from "react";

export type SheetFitGeometry = {
  readonly contentHeight: number;
  readonly containerHeight: number;
};

export const SheetFitContext = createContext<
  ((geometry: SheetFitGeometry | undefined) => void) | undefined
>(undefined);

export function useSheetFit() {
  const report = useContext(SheetFitContext);

  useEffect(() => (report === undefined ? undefined : () => report(undefined)), [report]);

  return useScrollGeometryChange(
    report === undefined
      ? undefined
      : (at) =>
          report({
            contentHeight: at.contentHeight + at.contentInsets.top + at.contentInsets.bottom,
            containerHeight: at.containerHeight,
          }),
  );
}
