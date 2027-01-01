import { useSyncExternalStore } from "react";
import type { AppStateSnapshot } from "../app-state.js";
import { accountKeyOf } from "../app-state-reads.js";
import { useHostData } from "./host-data.js";

export function useAppState<Slice>(select: (state: AppStateSnapshot) => Slice): Slice | undefined {
  const slice = useHostData().appState.slice(select);

  return useSyncExternalStore(slice.subscribe, slice.now, slice.now);
}

export { useAppState as useAppStateSlice };

export function useAccountKey(): string | undefined {
  return useAppState(accountKeyOf);
}
