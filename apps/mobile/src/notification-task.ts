import { inboxPushOf, inboxPushOfRequest, PUSH_KIND } from "@repo/features/inbox-push-wire";
import { Predicate } from "effect";
import {
  BackgroundNotificationTaskResult,
  dismissNotificationAsync,
  getPresentedNotificationsAsync,
  type NotificationTaskPayload,
  registerTaskAsync,
} from "expo-notifications";
import { defineTask } from "expo-task-manager";
import { settleInboxWidget } from "./inbox-widget/inbox-widget-file.js";

const SETTLED_PUSH_TASK = "inbox-settled-push";

export function dismissThreadNotifications(itemId: string): Promise<void> {
  return getPresentedNotificationsAsync()
    .then((presented) =>
      Promise.all(
        presented
          .filter((notification) => {
            const push = inboxPushOfRequest(notification.request);

            return push !== undefined && "itemId" in push && push.itemId === itemId;
          })
          .map((notification) => dismissNotificationAsync(notification.request.identifier)),
      ),
    )
    .then(() => undefined);
}

function settledItemOf(payload: NotificationTaskPayload): string | undefined {
  if ("actionIdentifier" in payload) return undefined;
  const push = inboxPushOf(payload.data);

  return push?.kind === PUSH_KIND.SETTLED ? push.itemId : undefined;
}

function badgeOf(payload: NotificationTaskPayload): number | undefined {
  if ("actionIdentifier" in payload) return undefined;
  const badge = payload.aps?.badge;

  return Predicate.isNumber(badge) ? badge : undefined;
}

defineTask<NotificationTaskPayload>(SETTLED_PUSH_TASK, ({ data, error }) => {
  if (error !== null && error !== undefined) {
    console.error("The background push could not be read.", error);

    return Promise.resolve(BackgroundNotificationTaskResult.Failed);
  }

  const itemId = settledItemOf(data);

  if (itemId === undefined) return Promise.resolve(BackgroundNotificationTaskResult.NoData);

  try {
    settleInboxWidget(itemId, badgeOf(data));
  } catch (failure) {
    console.error("The Inbox widget was not moved by the settled thread.", failure);
  }

  return dismissThreadNotifications(itemId).then(
    () => BackgroundNotificationTaskResult.NewData,
    (cause: unknown) => {
      console.error("The settled thread's notification was not removed.", cause);

      return BackgroundNotificationTaskResult.Failed;
    },
  );
});

registerTaskAsync(SETTLED_PUSH_TASK).catch((cause: unknown) =>
  console.error("The settled push task was not registered.", cause),
);
