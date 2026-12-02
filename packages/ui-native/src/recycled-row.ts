// recycled-row.ts -- which item a recycled list's cell draws now, so what a row's pieces hold of one item is let go as the cell is handed another, as a UIKit cell's prepareForReuse lets it go.

import { useRecyclingState } from "@shopify/flash-list";
import {
  createContext,
  type DependencyList,
  type Dispatch,
  type SetStateAction,
  useContext,
} from "react";

/**
 * The item a cell of a recycled list draws now, by its key; none outside
 * such a list. Note that a list keeps each cell's views and hands the cell
 * another item as it scrolls, as Slack's and UIKit's lists reuse a cell,
 * rather than building each row anew, so the pieces of a row that hold
 * something of the item they drew (a measured width, a fold left open, a
 * picture's size, words being selected) read this to let it go.
 */
export const RecycledRow = createContext<string | undefined>(undefined);

/** The item the cell drawing the caller draws now, by its key; none outside a recycled list. */
export function useRecycledRow(): string | undefined {
  return useContext(RecycledRow);
}

/**
 * State a row's piece holds of the item its cell draws, which stands at
 * `initial` again as the cell is handed another item, or as any of `also`
 * moves (FlashList's own `useRecyclingState`), and holds as `useState` does
 * outside a recycled list. Note that it is reset as it is read, never set
 * while the row draws, so a reset tells the list nothing; and that a
 * message streaming its words is the same item throughout, so nothing it
 * holds is let go as its words grow.
 */
export function useRecycledRowState<State>(
  initial: State | (() => State),
  also: DependencyList = [],
): [State, Dispatch<SetStateAction<State>>] {
  return useRecyclingState(initial, [useRecycledRow(), ...also]);
}
