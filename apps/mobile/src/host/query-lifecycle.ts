import { onlineManager, QueryClient } from "@tanstack/react-query";
import * as Predicate from "effect/Predicate";

const FRESH_FOR_MS = 30_000;

export function appQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: ({ state }) => (Predicate.hasProperty(state.data, "failure") ? 0 : FRESH_FOR_MS),
        refetchOnWindowFocus: false,
      },
    },
  });
}

export function followOnline(
  onNetworkChanged: (listener: (online: boolean) => void) => () => void,
): () => void {
  onlineManager.setEventListener((setOnline) => onNetworkChanged(setOnline));

  return () => onlineManager.setEventListener(() => () => {});
}
