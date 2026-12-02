// selection-ink.ts -- the one ink a row's words and marks take while it stands on the system sidebar list's selection, and whether a row stands there.

import { foregroundStyle, type ModifierConfig } from "@expo/ui/swift-ui/modifiers";
import { createContext, useContext } from "react";

/**
 * The system's primary hierarchical style, which the system's sidebar list
 * turns with its selection: white on its focused accent fill, and the
 * label's ink on the gray it stands a selection on while another column
 * holds the focus, as Mail's selected rows draw every word and mark.
 */
export const SELECTION_INK = { type: "hierarchical", style: "primary" } as const;

/**
 * Whether the row a word or a mark stands in stands on the system sidebar
 * list's selection (`RowFrame`), so each takes the selection's one ink rather
 * than its own, which the selection's fill left unreadable: a time in the
 * muted ink, a needs-you count on its own copper, a status ring in its tone.
 * False everywhere else.
 */
export const RowOnSelectionContext = createContext(false);

/** The ink a row's word or mark stands in: `ink`, its own, or on the sidebar's selection the selection's (`SELECTION_INK`). */
export function useRowInk(ink: string): string | typeof SELECTION_INK {
  return useContext(RowOnSelectionContext) ? SELECTION_INK : ink;
}

/**
 * A mark's ink as an `Image` takes it: `ink` as its color, or on the
 * sidebar's selection no color, the selection's ink standing as a modifier
 * instead, since an image's color takes a color alone.
 */
export function useImageInk(ink: string): {
  readonly color: { readonly color?: string };
  readonly modifiers: readonly ModifierConfig[];
} {
  return useContext(RowOnSelectionContext)
    ? { color: {}, modifiers: [foregroundStyle(SELECTION_INK)] }
    : { color: { color: ink }, modifiers: [] };
}
