import type { NotificationBehavior } from "expo-notifications";
import type { AppState } from "react-native";

export function foregroundNotificationBehavior(
  appState: typeof AppState.currentState,
): NotificationBehavior {
  const inFront = appState === "active";

  return {
    shouldShowBanner: !inFront,
    shouldShowList: !inFront,
    shouldPlaySound: false,
    shouldSetBadge: true,
  };
}
