/**
 * held-reminder-model.ts -- the reminder come due a card of a feed marks its message with, held while the feed stays open, so the line that says it does not drop out from under the reader as viewing the card lets the reminder go.
 *
 * A message a reminder came due on says so in a line over its name
 * (`MessageReminder`), and viewing its card lets the reminder go
 * (`feedEntryRead`). Weighed afresh, the line would drop out as the reader
 * looked at it, moving the message and every line under it up. So a view
 * holds the reminder a card marked as it first stood for the reader
 * (`heldReminders`) and draws it until the view goes, as New is held
 * (`new-line-model.ts`); the view opened again draws what stands then. The
 * held mark is a mark alone, offering no × and no Remove, since no reminder
 * stands for them to act on; a reminder standing again, on a message or the
 * whole thread, is drawn as it stands and lets the held one go, and so does
 * the reader removing one on the card (`letGo`).
 *
 * It reads no DOM and no React, so the panel and the iPhone hold a card's
 * reminder alike.
 */

import type { MessageReminder } from "./inbox-feed-model.js";

/** The reminders a view holds while it stays open, each by the key of the thread it stands on. */
export interface HeldReminders {
  /**
   * The reminder come due the thread of `key` marks only because the view
   * held it: the one `fresh` came due on as the thread stood `ready` for the
   * reader, once nothing of the thread's reminder stands any more; none while
   * one stands (`fresh`, or `standing` for one on no message, such as a
   * reminder set again on the whole item), which the view draws itself, and
   * which lets go of the held one. Note that a held mark is a mark alone:
   * nothing it draws removes or changes a reminder, since none stands.
   */
  readonly held: (
    key: string,
    ready: boolean,
    fresh: MessageReminder | undefined,
    standing: boolean,
  ) => MessageReminder | undefined;
  /** Lets go of the reminder held for `key`, as the reader removing one on its thread does. */
  readonly letGo: (key: string) => void;
}

/** A view's held reminders (`HeldReminders`), none yet. */
export function heldReminders(): HeldReminders {
  const kept = new Map<string, MessageReminder>();

  return {
    held: (key, ready, fresh, standing) => {
      if (fresh?.due === true && ready) kept.set(key, fresh);
      else if (fresh !== undefined || standing) kept.delete(key);

      return fresh === undefined && !standing ? kept.get(key) : undefined;
    },
    letGo: (key) => {
      kept.delete(key);
    },
  };
}
