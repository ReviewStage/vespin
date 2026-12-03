import { type AppStateSnapshot, networkConnected } from "@repo/host/app-state";
import { ServiceReached } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { appStateQuery } from "./use-app-state.js";

const selectConnected = (state: AppStateSnapshot): boolean => networkConnected(state.network);

export function useConnected(): boolean {
  return useQuery({ ...appStateQuery, select: selectConnected }).data ?? true;
}

export function ServiceReachedByWindow({ children }: { children: ReactNode }): React.JSX.Element {
  return createElement(ServiceReached, { value: useConnected() }, children);
}
