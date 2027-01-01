import { inboxPushOfRequest } from "@repo/features/inbox-push-wire";
import {
  handleSettledPush,
  SETTLED_PUSH_FAILURE,
  SETTLED_PUSH_OUTCOME,
} from "@repo/features/settled-push-task";
import {
  BackgroundNotificationTaskResult,
  dismissNotificationAsync,
  getPresentedNotificationsAsync,
  type NotificationTaskPayload,
  registerTaskAsync,
} from "expo-notifications";
import { defineTask } from "expo-task-manager";
import { settledPushReports } from "./crash-reports.js";
import { settleInboxWidget } from "./inbox-widget/inbox-widget-file.js";
import { liveActivityModule } from "./live-activity/live-activity-module.js";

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

const TASK_RESULT = {
  [SETTLED_PUSH_OUTCOME.NEW_DATA]: BackgroundNotificationTaskResult.NewData,
  [SETTLED_PUSH_OUTCOME.NO_DATA]: BackgroundNotificationTaskResult.NoData,
  [SETTLED_PUSH_OUTCOME.FAILED]: BackgroundNotificationTaskResult.Failed,
} as const;

defineTask<NotificationTaskPayload>(SETTLED_PUSH_TASK, async (push) => {
  const outcome = await handleSettledPush(push, {
    keepAgentsWidget: (contentState) => liveActivityModule.keepAgentsWidget(contentState),
    settleInboxWidget,
    dismissThreadNotifications,
    telemetry: settledPushReports,
    now: () => performance.now(),
  });

  return TASK_RESULT[outcome];
});

registerTaskAsync(SETTLED_PUSH_TASK).catch((cause: unknown) =>
  settledPushReports.failed(SETTLED_PUSH_FAILURE.REGISTER, cause),
);
