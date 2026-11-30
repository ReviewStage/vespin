/**
 * held-reminder-model.ts -- the reminder come due a card of a feed marks its message with, held while the feed stays open, so the line that says it does not drop out from under the reader as viewing the card lets the reminder go.
 *
 * A message a reminder came due on says so in a line over its name
 * (`MessageReminder`), and viewing its card lets the reminder go
 * (`feedEntryRead`). Weighed afresh, the line would drop out as the reader
 * looked at it, moving the message and every line under it up. So a view
 * holds the reminder a card marked as it first stood for the reader
 * (`heldReminders`) and draws it until the view goes, as New is held
 * (`new-line-model.ts`); the view opened again draws what stands then. A
 * reminder the reader sets or removes on the card stands as they set it
 * (`letGo`), and one set again for later stands as set.
 *
 * It reads no DOM and no React, so the panel and the iPhone hold a card's
 * reminder alike.
 */

import type { MessageReminder } from "./inbox-feed-model.js";

/** The reminders a view holds while it stays open, each by the key of the thread it stands on. */
export interface HeldReminders {
  /** The reminder the thread of `key` marks: `fresh` while it came due or stands ahead, else the one come due it held as it stood `ready` for the reader. */
  readonly reminder: (
    key: string,
    ready: boolean,
    fresh: MessageReminder | undefined,
  ) => MessageReminder | undefined;
  /** Lets go of the reminder held for `key`, as the reader setting or removing one on its thread does. */
  readonly letGo: (key: string) => void;
}

/** A view's held reminders (`HeldReminders`), none yet. */
export function heldReminders(): HeldReminders {
  const held = new Map<string, MessageReminder>();

  return {
    reminder: (key, ready, fresh) => {
      if (fresh !== undefined) {
        if (fresh.due && ready) held.set(key, fresh);
        else if (!fresh.due) held.delete(key);

        return fresh;
      }

      return held.get(key);
    },
    letGo: (key) => {
      held.delete(key);
    },
  };
}
