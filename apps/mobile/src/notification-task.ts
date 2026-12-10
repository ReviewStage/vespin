import {
  agentsPushStateOf,
  inboxPushOf,
  inboxPushOfRequest,
  PUSH_KIND,
} from "@repo/features/inbox-push-wire";
import {
  BackgroundNotificationTaskResult,
  dismissNotificationAsync,
  getPresentedNotificationsAsync,
  type NotificationTaskPayload,
  registerTaskAsync,
} from "expo-notifications";
import { defineTask } from "expo-task-manager";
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

function settledItemOf(payload: NotificationTaskPayload): string | undefined {
  if ("actionIdentifier" in payload) return undefined;
  const push = inboxPushOf(payload.data);

  return push?.kind === PUSH_KIND.SETTLED ? push.itemId : undefined;
}

function agentsStateOf(payload: NotificationTaskPayload): string | undefined {
  if ("actionIdentifier" in payload) return undefined;
  const state = agentsPushStateOf(payload.data);

  return state === undefined ? undefined : JSON.stringify(state);
}

function keepAgentsWidget(contentState: string): Promise<BackgroundNotificationTaskResult> {
  return liveActivityModule.keepAgentsWidget(contentState).then(
    () => BackgroundNotificationTaskResult.NewData,
    (cause: unknown) => {
      console.error("Failed to update the agents widget from a background push.", cause);

      return BackgroundNotificationTaskResult.Failed;
    },
  );
}

defineTask<NotificationTaskPayload>(SETTLED_PUSH_TASK, ({ data, error }) => {
  if (error !== null && error !== undefined) {
    console.error("Failed to read the settled push task payload.", error);

    return Promise.resolve(BackgroundNotificationTaskResult.Failed);
  }

  const agentsState = agentsStateOf(data);

  if (agentsState !== undefined) return keepAgentsWidget(agentsState);
  const itemId = settledItemOf(data);

  if (itemId === undefined) return Promise.resolve(BackgroundNotificationTaskResult.NoData);

  try {
    settleInboxWidget(itemId);
  } catch (failure) {
    console.error("Failed to update the Inbox widget for a settled thread.", failure);
  }

  return dismissThreadNotifications(itemId).then(
    () => BackgroundNotificationTaskResult.NewData,
    (cause: unknown) => {
      console.error("Failed to dismiss the settled thread's notification.", cause);

      return BackgroundNotificationTaskResult.Failed;
    },
  );
});

registerTaskAsync(SETTLED_PUSH_TASK).catch((cause: unknown) =>
  console.error("Failed to register the settled push task.", cause),
);
