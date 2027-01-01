import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  PRODUCT_PUSH_KIND,
  PRODUCT_PUSH_LAUNCH,
  PRODUCT_SURFACE_EVENT,
  type ProductPushKind,
} from "@repo/features/analytics";
import {
  INBOX_PUSH_ACTION,
  INBOX_PUSH_PRESS,
  type InboxPush,
  type InboxPushPress,
  inboxPushOfRequest,
  inboxPushResponseOf,
  PUSH_CATEGORY,
  PUSH_KIND,
} from "@repo/features/inbox-push-wire";
import { NOT_RESOLVED } from "@repo/features/inbox-write-words";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ } from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
import {
  clearLastNotificationResponse,
  dismissAllNotificationsAsync,
  type NotificationAction,
  type NotificationResponse,
  setBadgeCountAsync,
  setNotificationCategoryAsync,
  setNotificationHandler,
  useLastNotificationResponse,
} from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { appReturnsModule } from "./app-returns-module.js";
import { recordPushOpen } from "./crash-reports.js";
import { useHostActs, useHostCount } from "./host/host-provider.js";
import { refusedWords } from "./inbox/refused-words.js";
import { useOnTabHeld } from "./inbox/use-held-route.js";
import { pressFromNotification } from "./inbox/use-thread-answer.js";
import { APP_BUILD } from "./installed-build.js";
import { foregroundNotificationBehavior } from "./notification-behavior.js";
import { ON_TAB_ANCHORED } from "./open-link.js";
import {
  beginPushOpen,
  cancelPushOpen,
  pushActionOf,
  pushOpenCounted,
  pushTapCounted,
  pushTappedAt,
} from "./push-open.js";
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

const CATEGORY_ACTIONS: Record<
  (typeof PUSH_CATEGORY)[keyof typeof PUSH_CATEGORY],
  NotificationAction[]
> = {
  [PUSH_CATEGORY.REPLY]: [REPLY_ACTION],
  [PUSH_CATEGORY.POST]: [MARK_DONE_ACTION, REPLY_ACTION],
  [PUSH_CATEGORY.DECIDE]: [],
  [PUSH_CATEGORY.REMINDER]: [REMINDER_SNOOZE_1H_ACTION, REMINDER_DONE_ACTION],
  [PUSH_CATEGORY.RUN_FAILED]: [],
};

const PUSH_KIND_COUNTED = {
  [PUSH_KIND.ASK]: PRODUCT_PUSH_KIND.ASK,
  [PUSH_KIND.POST]: PRODUCT_PUSH_KIND.POST,
  [PUSH_KIND.RUN_FAILED]: PRODUCT_PUSH_KIND.RUN_FAILED,
  [PUSH_KIND.REMINDER]: PRODUCT_PUSH_KIND.REMINDER,
} as const satisfies Record<Exclude<InboxPush["kind"], typeof PUSH_KIND.SETTLED>, ProductPushKind>;

setNotificationHandler({
  handleNotification: () => Promise.resolve(foregroundNotificationBehavior(AppState.currentState)),
});

export function useInboxNotifications(signedIn: boolean): void {
  const router = useRouter();
  const onTab = useOnTabHeld();
  const acts = useHostActs();
  const write = useWrite();
  const count = useHostCount();
  const response = useLastNotificationResponse();
  const atLaunch = useRef<NotificationResponse | null | undefined>(undefined);

  useEffect(() => {
    void Object.entries(CATEGORY_ACTIONS).reduce(
      (chain, [category, actions]) =>
        chain.then(() =>
          setNotificationCategoryAsync(category, actions).then(
            () => undefined,
            (cause: unknown) =>
              console.error(`The notification category ${category} was not registered.`, cause),
          ),
        ),
      Promise.resolve(),
    );
  }, []);

  useEffect(() => {
    if (atLaunch.current === undefined) atLaunch.current = response;
  }, [response]);

  useEffect(() => (signedIn ? cancelPushOpen : undefined), [signedIn]);

  useEffect(() => {
    if (!signedIn || response === undefined || response === null) return;
    clearLastNotificationResponse();

    const push = inboxPushOfRequest(response.notification.request);

    if (push === undefined || push.kind === PUSH_KIND.SETTLED) return;

    const opened = inboxPushResponseOf(push, {
      actionId: response.actionIdentifier,
      ...(response.userText === undefined ? undefined : { text: response.userText }),
    });

    if (opened === undefined) return;

    const launch =
      response === atLaunch.current ? PRODUCT_PUSH_LAUNCH.COLD : PRODUCT_PUSH_LAUNCH.WARM;

    const tap = {
      kind: PUSH_KIND_COUNTED[push.kind],
      launch,
      action: pushActionOf(response.actionIdentifier, opened.press),
    };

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

    if (opened.route === undefined) {
      count(PRODUCT_SURFACE_EVENT.PUSH_OPEN, { ...pushTapCounted(tap), ...APP_BUILD });

      return;
    }

    const route = onTab(opened.route);
    beginPushOpen(
      { ...tap, startedAt: pushTappedAt(launch, appReturnsModule.lastReturn()), route },
      (ended) => {
        count(PRODUCT_SURFACE_EVENT.PUSH_OPEN, { ...pushOpenCounted(ended), ...APP_BUILD });
        recordPushOpen(ended);
      },
    );
    router.push(route, ON_TAB_ANCHORED);
  }, [signedIn, response, router, onTab, acts, write, count]);
}

export function clearAccountNotifications(): Promise<void> {
  return Promise.all([dismissAllNotificationsAsync(), setBadgeCountAsync(0)]).then(
    () => undefined,
    (cause: unknown) => console.error("The account's notifications were not cleared.", cause),
  );
}
