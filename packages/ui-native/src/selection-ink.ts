import { foregroundStyle, type ModifierConfig, tint } from "@expo/ui/swift-ui/modifiers";
import { createContext, useContext } from "react";
import { prominentInk } from "./interactions.js";

export const SELECTION_INK = { type: "hierarchical", style: "primary" } as const;

export const RowOnSelectionContext = createContext(false);

export function useRowInk(ink: string): readonly ModifierConfig[] {
  return useContext(RowOnSelectionContext)
    ? [prominentInk({ color: ink })]
    : [foregroundStyle(ink)];
}

export function useRowTint(ink: string): readonly ModifierConfig[] {
  return useContext(RowOnSelectionContext)
    ? [prominentInk({ color: ink }, { tint: true })]
    : [tint(ink)];
}

export function useImageInk(ink: string): {
  readonly color: { readonly color?: string };
  readonly modifiers: readonly ModifierConfig[];
} {
  return useContext(RowOnSelectionContext)
    ? { color: {}, modifiers: [prominentInk({ color: ink })] }
    : { color: { color: ink }, modifiers: [] };
}
