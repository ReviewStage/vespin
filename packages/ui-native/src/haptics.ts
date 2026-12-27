import {
  ImpactFeedbackStyle,
  impactAsync,
  NotificationFeedbackType,
  notificationAsync,
  selectionAsync,
} from "expo-haptics";
import { Platform } from "react-native";
import { BUZZ, type Buzz, dispatchBuzz, type HapticDriver } from "./haptics-model.js";

export { BUZZ, type Buzz };

const IOS_DRIVER: HapticDriver = {
  [BUZZ.SELECTION]: () => selectionAsync(),
  [BUZZ.LIGHT]: () => impactAsync(ImpactFeedbackStyle.Light),
  [BUZZ.MEDIUM]: () => impactAsync(ImpactFeedbackStyle.Medium),
  [BUZZ.SUCCESS]: () => notificationAsync(NotificationFeedbackType.Success),
  [BUZZ.WARNING]: () => notificationAsync(NotificationFeedbackType.Warning),
  [BUZZ.ERROR]: () => notificationAsync(NotificationFeedbackType.Error),
};

export function buzz(kind: Buzz): void {
  dispatchBuzz(kind, Platform.OS === "ios" ? IOS_DRIVER : undefined);
}
