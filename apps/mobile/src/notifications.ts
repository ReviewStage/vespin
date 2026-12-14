import {
  INBOX_PUSH_ACTION,
  inboxPushOfRequest,
  inboxPushResponseOf,
  PUSH_CATEGORY,
} from "@repo/features/inbox-push-wire";
import {
  clearLastNotificationResponse,
  dismissAllNotificationsAsync,
  type NotificationAction,
  setBadgeCountAsync,
  setNotificationCategoryAsync,
  setNotificationHandler,
  useLastNotificationResponse,
} from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";
import { pressFromNotification } from "./inbox/use-thread-answer.js";
import { foregroundNotificationBehavior } from "./notification-behavior.js";
import { useOnTab } from "./tab-route.js";

const REPLY_ACTIONS: NotificationAction[] = [
  {
    identifier: INBOX_PUSH_ACTION.REPLY,
    buttonTitle: "Reply",
    textInput: { submitButtonTitle: "Send", placeholder: "Reply" },
    options: { opensAppToForeground: true },
  },
];

setNotificationHandler({
  handleNotification: () => Promise.resolve(foregroundNotificationBehavior(AppState.currentState)),
});

export function useInboxNotifications(signedIn: boolean): void {
  const router = useRouter();
  const onTab = useOnTab();
  const response = useLastNotificationResponse();
  useEffect(() => {
    setNotificationCategoryAsync(PUSH_CATEGORY.REPLY, REPLY_ACTIONS)
      .catch((cause: unknown) =>
        console.error("The reply's notification category was not registered.", cause),
      )
      .then(() => setNotificationCategoryAsync(PUSH_CATEGORY.DECIDE, []))
      .catch((cause: unknown) =>
        console.error("The decide's notification category was not registered.", cause),
      );
  }, []);
  useEffect(() => {
    if (!signedIn || response === undefined || response === null) return;
    clearLastNotificationResponse();

    const opened = inboxPushResponseOf(inboxPushOfRequest(response.notification.request), {
      actionId: response.actionIdentifier,
      ...(response.userText === undefined ? undefined : { text: response.userText }),
    });

    if (opened === undefined) return;

    if (opened.press !== undefined) pressFromNotification(opened.press);
    router.push(onTab(opened.route));
  }, [signedIn, response, router, onTab]);
}

export function clearAccountNotifications(): Promise<void> {
  return Promise.all([dismissAllNotificationsAsync(), setBadgeCountAsync(0)]).then(
    () => undefined,
    (cause: unknown) => console.error("The account's notifications were not cleared.", cause),
  );
}
