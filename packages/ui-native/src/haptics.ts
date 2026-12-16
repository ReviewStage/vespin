import {
  ImpactFeedbackStyle,
  impactAsync,
  NotificationFeedbackType,
  notificationAsync,
  selectionAsync,
} from "expo-haptics";
import { Platform } from "react-native";
import {
  BUZZ,
  type Buzz,
  dispatchBuzz,
  type HapticDriver,
  IMPACT_STYLE,
  type ImpactStyle,
  NOTIFICATION_STYLE,
  type NotificationStyle,
} from "./haptics-model.js";

export { BUZZ, type Buzz };

const IMPACT_FEEDBACK = {
  [IMPACT_STYLE.LIGHT]: ImpactFeedbackStyle.Light,
  [IMPACT_STYLE.MEDIUM]: ImpactFeedbackStyle.Medium,
} as const satisfies Record<ImpactStyle, ImpactFeedbackStyle>;

const NOTIFICATION_FEEDBACK = {
  [NOTIFICATION_STYLE.SUCCESS]: NotificationFeedbackType.Success,
  [NOTIFICATION_STYLE.WARNING]: NotificationFeedbackType.Warning,
  [NOTIFICATION_STYLE.ERROR]: NotificationFeedbackType.Error,
} as const satisfies Record<NotificationStyle, NotificationFeedbackType>;

const IOS_DRIVER: HapticDriver = {
  selection: () => selectionAsync(),
  impact: (style) => impactAsync(IMPACT_FEEDBACK[style]),
  notification: (style) => notificationAsync(NOTIFICATION_FEEDBACK[style]),
};

export function buzz(kind: Buzz): void {
  dispatchBuzz(kind, Platform.OS === "ios" ? IOS_DRIVER : undefined);
}
