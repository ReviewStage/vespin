import { NotificationFeedbackType, notificationAsync, selectionAsync } from "expo-haptics";

export const BUZZ = {
  SUCCESS: "success",
  WARNING: "warning",
  ERROR: "error",
  SELECTION: "selection",
} as const;

export type Buzz = (typeof BUZZ)[keyof typeof BUZZ];

const NOTIFICATION_FEEDBACK = {
  [BUZZ.SUCCESS]: NotificationFeedbackType.Success,
  [BUZZ.WARNING]: NotificationFeedbackType.Warning,
  [BUZZ.ERROR]: NotificationFeedbackType.Error,
} as const;

export function buzz(kind: Buzz): void {
  const played =
    kind === BUZZ.SELECTION ? selectionAsync() : notificationAsync(NOTIFICATION_FEEDBACK[kind]);

  played.catch((cause: unknown) => console.error("The buzz did not go.", cause));
}
