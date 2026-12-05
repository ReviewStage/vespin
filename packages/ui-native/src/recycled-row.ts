import { useRecyclingState } from "@shopify/flash-list";
import {
  createContext,
  type DependencyList,
  type Dispatch,
  type SetStateAction,
  useContext,
} from "react";

export const RecycledRow = createContext<string | undefined>(undefined);

export function useRecycledRow(): string | undefined {
  return useContext(RecycledRow);
}

export function useRecycledRowState<State>(
  initial: State | (() => State),
  also: DependencyList = [],
): [State, Dispatch<SetStateAction<State>>] {
  return useRecyclingState(initial, [useRecycledRow(), ...also]);
}
