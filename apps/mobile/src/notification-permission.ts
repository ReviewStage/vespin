import {
  PRODUCT_NOTIFICATION_PERMISSION,
  type ProductNotificationPermission,
} from "@repo/features/analytics";
import { useHeldValue } from "@repo/ui-native/held-value";
import { openSettings, openURL } from "expo-linking";
import {
  getPermissionsAsync,
  type NotificationPermissionsStatus,
  requestPermissionsAsync,
} from "expo-notifications";
import { useEffect } from "react";
import { AppState } from "react-native";
import { reportPermissionFailure } from "./crash-reports.js";
import { followedRead } from "./followed-read.js";
import { PERMISSION_STEP, permissionFunnel } from "./permission-funnel.js";
import { captureAppEvent } from "./session-replay.js";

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

function standingOf(answer: NotificationPermissionsStatus): NotificationStanding {
  if (answer.granted) return NOTIFICATION_STANDING.ALLOWED;

  if (!answer.canAskAgain) return NOTIFICATION_STANDING.REFUSED;

  return NOTIFICATION_STANDING.UNASKED;
}

const PERMISSION_OF = {
  [NOTIFICATION_STANDING.ALLOWED]: PRODUCT_NOTIFICATION_PERMISSION.GRANTED,
  [NOTIFICATION_STANDING.REFUSED]: PRODUCT_NOTIFICATION_PERMISSION.DENIED,
  [NOTIFICATION_STANDING.UNASKED]: PRODUCT_NOTIFICATION_PERMISSION.UNDETERMINED,
} as const satisfies Record<NotificationStanding, ProductNotificationPermission>;

const funnel = permissionFunnel({ report: reportPermissionFailure, capture: captureAppEvent });

const followedStanding = followedRead(
  () =>
    getPermissionsAsync().then((answer) => {
      const standing = standingOf(answer);
      funnel.stands(PERMISSION_OF[standing]);

      return standing;
    }),
  (cause) => funnel.failed(PERMISSION_STEP.READ, cause),
  AppState,
);

function askForNotifications(): void {
  funnel.asks();
  requestPermissionsAsync().then(followedStanding.refresh, (cause: unknown) =>
    funnel.failed(PERMISSION_STEP.ASK, cause),
  );
}

type UseNotificationPermissionResult = {
  readonly standing: NotificationStanding | undefined;
  readonly allow: () => void;
};

export function useNotificationPermission(): UseNotificationPermissionResult {
  const standing = useHeldValue(followedStanding);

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
