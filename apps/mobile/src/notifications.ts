import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  INBOX_PUSH_ACTION,
  INBOX_PUSH_PRESS,
  type InboxPushPress,
  inboxPushOfRequest,
  inboxPushResponseOf,
  PUSH_CATEGORY,
} from "@repo/features/inbox-push-wire";
import { NOT_RESOLVED } from "@repo/features/inbox-write-words";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ } from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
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
import { useHostActs } from "./host/host-provider.js";
import { useHeldRoute } from "./inbox/use-held-route.js";
import { pressFromNotification, refusedWords } from "./inbox/use-thread-answer.js";
import { foregroundNotificationBehavior } from "./notification-behavior.js";
import { ON_TAB_ANCHORED } from "./open-link.js";
import { useOnTab } from "./tab-route.js";
import { useWrite } from "./use-write.js";

const ONE_HOUR_MS = 60 * 60 * 1000;

const LATER_CHANGE_REFUSED = "Later wasn't changed.";

const REPLY_ACTION: NotificationAction = {
  identifier: INBOX_PUSH_ACTION.REPLY,
  buttonTitle: "Reply",
  textInput: { submitButtonTitle: "Send", placeholder: "Reply" },
  options: { opensAppToForeground: true },
};

const MARK_DONE_ACTION: NotificationAction = {
  identifier: INBOX_PUSH_ACTION.MARK_DONE,
  buttonTitle: "Mark done",
  options: { opensAppToForeground: true },
};

const REMINDER_SNOOZE_1H_ACTION: NotificationAction = {
  identifier: INBOX_PUSH_ACTION.REMINDER_SNOOZE_1H,
  buttonTitle: "Snooze 1h",
  options: { opensAppToForeground: true },
};

const REMINDER_DONE_ACTION: NotificationAction = {
  identifier: INBOX_PUSH_ACTION.REMINDER_DONE,
  buttonTitle: "Done",
  options: { opensAppToForeground: true },
};

const NOTIFICATION_CATEGORIES: readonly {
  readonly id: string;
  readonly actions: NotificationAction[];
  readonly label: string;
}[] = [
  { id: PUSH_CATEGORY.REPLY, actions: [REPLY_ACTION], label: "reply" },
  { id: PUSH_CATEGORY.POST, actions: [MARK_DONE_ACTION, REPLY_ACTION], label: "post" },
  { id: PUSH_CATEGORY.DECIDE, actions: [], label: "decide" },
  {
    id: PUSH_CATEGORY.REMINDER,
    actions: [REMINDER_SNOOZE_1H_ACTION, REMINDER_DONE_ACTION],
    label: "reminder",
  },
];

setNotificationHandler({
  handleNotification: () => Promise.resolve(foregroundNotificationBehavior(AppState.currentState)),
});

export function useInboxNotifications(signedIn: boolean): void {
  const router = useRouter();
  const onTab = useOnTab();
  const heldRoute = useHeldRoute();
  const acts = useHostActs();
  const write = useWrite();
  const response = useLastNotificationResponse();

  useEffect(() => {
    void NOTIFICATION_CATEGORIES.reduce(
      (chain, category) =>
        chain.then(() =>
          setNotificationCategoryAsync(category.id, category.actions).then(
            () => undefined,
            (cause: unknown) =>
              console.error(
                `The ${category.label}'s notification category was not registered.`,
                cause,
              ),
          ),
        ),
      Promise.resolve(),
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

    const handlePress = (press: InboxPushPress) => {
      switch (press.kind) {
        case INBOX_PUSH_PRESS.CHOOSE:
        case INBOX_PUSH_PRESS.REPLY:
          pressFromNotification(press);

          return;
        case INBOX_PUSH_PRESS.MARK_DONE: {
          const clientKey = randomUUID();
          void write(
            () =>
              acts[ACT_KIND.AGENTS_INBOX_CLOSE]({
                itemId: press.itemId,
                revision: press.revision,
                clientKey,
              }),
            {
              refused: (answer) =>
                "failure" in answer
                  ? refusedWords(answer.failure)
                  : answer.taken
                    ? undefined
                    : NOT_RESOLVED[answer.item.status],
              unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
              retry: (answer) => "failure" in answer,
              went: BUZZ.SUCCESS,
            },
          );

          return;
        }

        case INBOX_PUSH_PRESS.REMINDER_SNOOZE_1H:
          void write(
            () =>
              acts[ACT_KIND.LATER_CHANGE]({
                id: press.laterItemId,
                remindAt: Date.now() + ONE_HOUR_MS,
              }),
            {
              refused: (answer) => ("failure" in answer ? LATER_CHANGE_REFUSED : undefined),
              retry: true,
              went: BUZZ.SUCCESS,
            },
          );

          return;
        case INBOX_PUSH_PRESS.REMINDER_DONE:
          void write(
            () =>
              acts[ACT_KIND.LATER_CHANGE]({
                id: press.laterItemId,
                completed: true,
              }),
            {
              refused: (answer) => ("failure" in answer ? LATER_CHANGE_REFUSED : undefined),
              retry: true,
              went: BUZZ.SUCCESS,
            },
          );

          return;
      }
    };

    if (opened.press !== undefined) handlePress(opened.press);

    if (opened.route !== undefined) router.push(onTab(heldRoute(opened.route)), ON_TAB_ANCHORED);
  }, [signedIn, response, router, onTab, heldRoute, acts, write]);
}

export function clearAccountNotifications(): Promise<void> {
  return Promise.all([dismissAllNotificationsAsync(), setBadgeCountAsync(0)]).then(
    () => undefined,
    (cause: unknown) => console.error("The account's notifications were not cleared.", cause),
  );
}
