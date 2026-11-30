/**
 * inbox-widget-file.ts -- the Inbox widget's snapshot as the app keeps it in the App Group: written once it changed, at the next idle moment while the app runs, removed on a sign-out, and moved by a settled thread's background push, each followed by WidgetKit drawing the widget again.
 *
 * The widget draws only this file (`live-activity/InboxWidget.swift`), so
 * every change to it asks WidgetKit to draw again, which only the app's
 * native module can ask (`reloadInboxWidget`). Nothing here reads the host,
 * so a background launch for a push (`notification-task.ts`) moves the file
 * before anything of the host loads.
 */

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

/** The longest a snapshot waits for an idle moment before it is kept anyway, so a JS thread that never idles still moves the widget. */
const IDLE_TIMEOUT_MS = 2_000;

/** What the snapshot is read from while the app runs: the Inbox as it last moved, the time taken when it is kept. */
export type InboxWidgetMove = Omit<InboxWidgetSource, "now">;

/** The Inbox's last move not kept yet, which the next idle moment keeps; none while none waits. */
let waiting: InboxWidgetMove | undefined;

/** Logs a write or a removal the device refused; the next change tries again. */
function logRefusal(cause: unknown): void {
  console.error("The Inbox widget's snapshot was not kept.", cause);
}

/** Has the widget draw the file as it now stands. */
function redraw(): void {
  liveActivityModule.reloadInboxWidget();
}

/** Keeps `json` for the widget and has it drawn, unless the file holds it already. */
function keepJson(json: string): void {
  if (readAppGroupFile(APP_GROUP_FILE.INBOX_WIDGET) === json) return;
  writeAppGroupFile(APP_GROUP_FILE.INBOX_WIDGET, json);
  redraw();
}

/** Keeps the snapshot of the Inbox's last move, at the time it is kept. */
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

/** Keeps `snapshot` for the widget and has it drawn at once, unless the file holds it already. */
function keepInboxWidget(snapshot: InboxWidgetSnapshot): void {
  keepJson(inboxWidgetSnapshotJson(snapshot));
}

/**
 * Keeps the snapshot of `move` at the next idle moment, off the commit that
 * moved the Inbox. Note that the moves before that moment are coalesced into
 * the last, read and compared with the file only then, and a snapshot the
 * same as the file's writes nothing and asks WidgetKit for nothing, since
 * the Inbox moves on every thread's change and most of them leave the
 * widget's few rows as they stood. The file is compared rather than the
 * last JSON this process wrote, since the Notification Service Extension
 * moves it too, and the app's next change writes its own Inbox over that.
 */
export function keepInboxWidgetSoon(move: InboxWidgetMove): void {
  const scheduled = waiting !== undefined;
  waiting = move;

  if (!scheduled) requestIdleCallback(keepWaiting, { timeout: IDLE_TIMEOUT_MS });
}

/** Keeps the move still waiting for an idle moment at once, as the app leaves the foreground, since iOS may suspend it before that moment comes. */
export function keepInboxWidgetNow(): void {
  keepWaiting();
}

/** Forgets the snapshot, as a sign-out does, with any move still waiting, so the widget says to sign in and shows no thread of the account's. */
export function forgetInboxWidget(): void {
  waiting = undefined;

  try {
    removeAppGroupFile(APP_GROUP_FILE.INBOX_WIDGET);
    redraw();
  } catch (error) {
    logRefusal(error);
  }
}

/**
 * Moves the snapshot kept once a background push says the thread `itemId`
 * settled, with the push's badge; nothing before one is kept. Note that a
 * move still waiting for an idle moment is kept first, so the settle lands
 * on it rather than the older snapshot being written over the settle.
 */
export function settleInboxWidget(itemId: string, badge: number | undefined): void {
  keepWaiting();
  const file = readAppGroupFile(APP_GROUP_FILE.INBOX_WIDGET);
  const snapshot = file === undefined ? undefined : inboxWidgetSnapshotOf(file);

  if (snapshot === undefined) return;
  keepInboxWidget(inboxWidgetAfterSettle(snapshot, itemId, badge));
}
