// selection-ink.ts -- the inks a row's words and marks take while it stands on the system sidebar list's selection, and whether a row stands there.

import { foregroundStyle, type ModifierConfig, tint } from "@expo/ui/swift-ui/modifiers";
import { createContext, useContext } from "react";
import { prominentInk } from "./interactions.js";

/**
 * The system's primary hierarchical style, which the system's sidebar list
 * turns with its selection: white on its focused tint, and the label's ink
 * on the gray it stands a selection on while another column holds the
 * focus, as Mail's selected rows draw their titles.
 */
export const SELECTION_INK = { type: "hierarchical", style: "primary" } as const;

/**
 * Whether the row a word or a mark stands in stands on the system sidebar
 * list's selection (`RowFrame`), so each takes the selection's ink on its
 * focused tint rather than its own, which the tint left unreadable: a time
 * in the muted ink, a needs-you count on its own copper, a status ring in its
 * tone. On the selection's soft gray, while another column holds the focus,
 * each keeps its own (`prominentInk`). False everywhere else.
 */
export const RowOnSelectionContext = createContext(false);

/** A word's or a mark's foreground: `ink`, its own, but on the sidebar's focused selection the selection's (`prominentInk`). */
export function useRowInk(ink: string): readonly ModifierConfig[] {
  return useContext(RowOnSelectionContext)
    ? [prominentInk({ color: ink })]
    : [foregroundStyle(ink)];
}

/** A mark's tint, such as a gauge's: `ink`, its own, but on the sidebar's focused selection the selection's (`prominentInk`). */
export function useRowTint(ink: string): readonly ModifierConfig[] {
  return useContext(RowOnSelectionContext)
    ? [prominentInk({ color: ink }, { tint: true })]
    : [tint(ink)];
}

/**
 * A mark's ink as an `Image` takes it: `ink` as its color, or on the
 * sidebar's selection as a modifier choosing between it and the
 * selection's ink (`prominentInk`), since an image's own color stands
 * innermost and would win over the selection's.
 */
export function useImageInk(ink: string): {
  readonly color: { readonly color?: string };
  readonly modifiers: readonly ModifierConfig[];
} {
  return useContext(RowOnSelectionContext)
    ? { color: {}, modifiers: [prominentInk({ color: ink })] }
    : { color: { color: ink }, modifiers: [] };
}
