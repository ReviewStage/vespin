import { focusManager, onlineManager } from "@tanstack/react-query";
import type { AppStateStatus, NativeEventSubscription } from "react-native";

export function followQueryLifecycle(
  appState: {
    addEventListener: (
      event: "change",
      listener: (status: AppStateStatus) => void,
    ) => NativeEventSubscription;
  },
  onNetworkChanged: (listener: (online: boolean) => void) => () => void,
): () => void {
  const subscription = appState.addEventListener("change", (status) => {
    focusManager.setFocused(status === "active");
  });

  onlineManager.setEventListener((setOnline) => onNetworkChanged(setOnline));

  return () => {
    subscription.remove();
    onlineManager.setEventListener(() => () => {});
  };
}
