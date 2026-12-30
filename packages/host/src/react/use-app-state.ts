import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { useSyncExternalStore } from "react";
import type { AppStateSnapshot } from "../app-state.js";
import { useHostData } from "./host-data.js";

export function useAppState<Slice>(select: (state: AppStateSnapshot) => Slice): Slice | undefined {
  const slice = useHostData().appState.slice(select);

  return useSyncExternalStore(slice.subscribe, slice.now, slice.now);
}

export { useAppState as useAppStateSlice };

const selectAccountKey = ({ account }: AppStateSnapshot): string | undefined =>
  account.status === ACCOUNT_STATUS.SIGNED_IN ? (account.id ?? account.email) : undefined;

export function useAccountKey(): string | undefined {
  return useAppState(selectAccountKey);
}
