import { useIsFocused } from "expo-router";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

function hearAppState(heard: () => void): () => void {
  const subscription = AppState.addEventListener("change", heard);

  return () => subscription.remove();
}

function appActive(): boolean {
  return AppState.currentState === "active";
}

export function useOnScreen(): boolean {
  const focused = useIsFocused();
  const active = useSyncExternalStore(hearAppState, appActive);

  return focused && active;
}
