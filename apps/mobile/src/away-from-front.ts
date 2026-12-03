import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

let cameActive = AppState.currentState === "active";

AppState.addEventListener("change", (state) => {
  if (state === "active") cameActive = true;
});

function hearAppState(heard: () => void): () => void {
  const subscription = AppState.addEventListener("change", heard);

  return () => subscription.remove();
}

function awayFromFront(): boolean {
  return cameActive && AppState.currentState !== "active";
}

export function useAwayFromFront(): boolean {
  return useSyncExternalStore(hearAppState, awayFromFront);
}
