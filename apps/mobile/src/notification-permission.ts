import { changeSignal } from "@repo/ui-native";
import { openSettings, openURL } from "expo-linking";
import {
  getPermissionsAsync,
  type NotificationPermissionsStatus,
  requestPermissionsAsync,
} from "expo-notifications";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";

const NOTIFICATION_SETTINGS_URL = "app-settings:notifications";

export function openNotificationSettings(): void {
  openURL(NOTIFICATION_SETTINGS_URL)
    .catch(() => openSettings())
    .catch((cause: unknown) => console.error("iOS's Settings did not open.", cause));
}

export const NOTIFICATION_WORDS = {
  OFF: "Notifications are off",
  TURN_ON: "Turn on notifications",
  OPEN_SETTINGS: "Open iOS Settings",
} as const;

export const NOTIFICATION_STANDING = {
  ALLOWED: "allowed",
  REFUSED: "refused",
  UNASKED: "unasked",
} as const;

export type NotificationStanding =
  (typeof NOTIFICATION_STANDING)[keyof typeof NOTIFICATION_STANDING];

const answered = changeSignal();

function standingOf(answer: NotificationPermissionsStatus): NotificationStanding {
  if (answer.granted) return NOTIFICATION_STANDING.ALLOWED;

  if (!answer.canAskAgain) return NOTIFICATION_STANDING.REFUSED;

  return NOTIFICATION_STANDING.UNASKED;
}

function askForNotifications(): void {
  requestPermissionsAsync().then(
    () => {
      answered.tell();
    },
    (cause: unknown) => console.error("The notification permission was not asked.", cause),
  );
}

type UseNotificationPermissionResult = {
  readonly standing: NotificationStanding | undefined;
  readonly allow: () => void;
};

export function useNotificationPermission(): UseNotificationPermissionResult {
  const [standing, setStanding] = useState<NotificationStanding | undefined>(undefined);

  const read = useCallback(() => {
    getPermissionsAsync().then(
      (answer) => setStanding(standingOf(answer)),
      (cause: unknown) => console.error("The notification permission could not be read.", cause),
    );
  }, []);

  useEffect(() => {
    read();
    const stop = answered.subscribe(read);

    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") read();
    });

    return () => {
      stop();
      subscription.remove();
    };
  }, [read]);

  const allow = () => {
    if (standing === NOTIFICATION_STANDING.REFUSED) {
      openNotificationSettings();

      return;
    }

    askForNotifications();
  };

  return { standing, allow };
}

export function useNotificationPrompt(asks: boolean): void {
  const { standing } = useNotificationPermission();
  const unasked = asks && standing === NOTIFICATION_STANDING.UNASKED;

  useEffect(() => {
    if (unasked) askForNotifications();
  }, [unasked]);
}
