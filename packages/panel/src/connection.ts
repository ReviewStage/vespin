import { type AppStateSnapshot, networkConnected } from "@repo/host/app-state";
import { ServiceReached } from "@repo/ui";

import { createElement, type ReactNode } from "react";
import { useAppStateSlice } from "./use-app-state.js";

export const selectConnected = (state: AppStateSnapshot): boolean =>
  networkConnected(state.network);

export function useConnected(): boolean {
  return useAppStateSlice(selectConnected) ?? true;
}

export function ServiceReachedByWindow({ children }: { children: ReactNode }): React.JSX.Element {
  return createElement(ServiceReached, { value: useConnected() }, children);
}
