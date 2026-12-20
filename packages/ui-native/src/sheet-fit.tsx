import { useScrollGeometryChange } from "@expo/ui/swift-ui/modifiers";
import { createContext, useContext } from "react";

export type SheetFitGeometry = {
  readonly contentHeight: number;
  readonly containerHeight: number;
};

export const SheetFitContext = createContext<((geometry: SheetFitGeometry) => void) | undefined>(
  undefined,
);

export function useSheetFit() {
  const report = useContext(SheetFitContext);

  return useScrollGeometryChange(
    report === undefined
      ? undefined
      : (at) => report({ contentHeight: at.contentHeight, containerHeight: at.containerHeight }),
  );
}
