import {
  type InboxWidgetSnapshot,
  type InboxWidgetSource,
  inboxWidgetAfterSettle,
  inboxWidgetSnapshot,
  inboxWidgetSnapshotJson,
  inboxWidgetSnapshotOf,
} from "@repo/features/inbox-widget-model";
import {
  APP_GROUP_FILE,
  readAppGroupFile,
  removeAppGroupFile,
  writeAppGroupFile,
} from "../app-group.js";
import { liveActivityModule } from "../live-activity/live-activity-module.js";

const IDLE_TIMEOUT_MS = 2_000;

export type InboxWidgetMove = Omit<InboxWidgetSource, "now">;

let waiting: InboxWidgetMove | undefined;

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

function keepWaiting(): void {
  const move = waiting;
  waiting = undefined;

  if (move === undefined) return;

  try {
    keepJson(inboxWidgetSnapshotJson(inboxWidgetSnapshot({ ...move, now: Date.now() })));
  } catch (error) {
    logRefusal(error);
  }
}

function keepInboxWidget(snapshot: InboxWidgetSnapshot): void {
  keepJson(inboxWidgetSnapshotJson(snapshot));
}

export function keepInboxWidgetSoon(move: InboxWidgetMove): void {
  const scheduled = waiting !== undefined;
  waiting = move;

  if (!scheduled) requestIdleCallback(keepWaiting, { timeout: IDLE_TIMEOUT_MS });
}

export function keepInboxWidgetNow(): void {
  keepWaiting();
}

export function forgetInboxWidget(): void {
  waiting = undefined;

  try {
    removeAppGroupFile(APP_GROUP_FILE.INBOX_WIDGET);
    redraw();
  } catch (error) {
    logRefusal(error);
  }
}

export function settleInboxWidget(itemId: string, badge: number | undefined): void {
  keepWaiting();
  const file = readAppGroupFile(APP_GROUP_FILE.INBOX_WIDGET);
  const snapshot = file === undefined ? undefined : inboxWidgetSnapshotOf(file);

  if (snapshot === undefined) return;
  keepInboxWidget(inboxWidgetAfterSettle(snapshot, itemId, badge));
}
