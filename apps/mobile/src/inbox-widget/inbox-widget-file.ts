import {
  type InboxWidgetSnapshot,
  inboxWidgetAfterSettle,
  inboxWidgetSnapshot,
  inboxWidgetSnapshotJson,
  inboxWidgetSnapshotOf,
} from "@repo/features/inbox-widget-model";
import { onAccountEnd } from "../account-session.js";
import {
  APP_GROUP_FILE,
  readAppGroupFile,
  removeAppGroupFile,
  writeAppGroupFile,
} from "../app-group.js";
import { liveActivityModule } from "../live-activity/live-activity-module.js";
import { inboxWidgetWaitingOver } from "./inbox-widget-waiting.js";

const IDLE_TIMEOUT_MS = 2_000;

function logRefusal(cause: unknown): void {
  console.error("The Inbox widget's snapshot was not kept.", cause);
}

function redraw(): void {
  liveActivityModule.reloadInboxWidget();
}

function keepJson(json: string): void {
  if (readAppGroupFile(APP_GROUP_FILE.INBOX_WIDGET) === json) return;
  writeAppGroupFile(APP_GROUP_FILE.INBOX_WIDGET, json);
  redraw();
}

const waiting = inboxWidgetWaitingOver({
  keep: (source) => {
    try {
      keepJson(inboxWidgetSnapshotJson(inboxWidgetSnapshot(source)));
    } catch (error) {
      logRefusal(error);
    }
  },
  whenIdle: (then) => requestIdleCallback(then, { timeout: IDLE_TIMEOUT_MS }),
});

export const {
  hold: holdInboxWidget,
  keepSoon: keepInboxWidgetSoon,
  keepNow: keepInboxWidgetNow,
} = waiting;

function keepInboxWidget(snapshot: InboxWidgetSnapshot): void {
  keepJson(inboxWidgetSnapshotJson(snapshot));
}

onAccountEnd(() => {
  waiting.drop();

  try {
    removeAppGroupFile(APP_GROUP_FILE.INBOX_WIDGET);
    redraw();
  } catch (error) {
    logRefusal(error);
  }
});

export function settleInboxWidget(itemId: string): void {
  waiting.keepNow();
  const file = readAppGroupFile(APP_GROUP_FILE.INBOX_WIDGET);
  const snapshot = file === undefined ? undefined : inboxWidgetSnapshotOf(file);

  if (snapshot === undefined) return;
  keepInboxWidget(inboxWidgetAfterSettle(snapshot, itemId));
}
