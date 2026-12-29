import { focusManager, onlineManager, QueryClient } from "@tanstack/react-query";
import * as Predicate from "effect/Predicate";

const FRESH_FOR_MS = 30_000;

type Listen = (listener: (value: boolean) => void) => () => void;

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

export function followQueryLifecycle(
  onAppActiveChanged: Listen,
  onNetworkChanged: Listen,
): () => void {
  const stopHearing = onAppActiveChanged((active) => focusManager.setFocused(active));

  onlineManager.setEventListener((setOnline) => onNetworkChanged(setOnline));

  return () => {
    stopHearing();
    onlineManager.setEventListener(() => () => {});
  };
}
