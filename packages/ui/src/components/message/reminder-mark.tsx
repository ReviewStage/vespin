/**
 * reminder-mark.tsx -- the reader's reminder as every surface says it: the clock and Reminder, then when it was for, as the Inbox's row says a reminder's time.
 *
 * A reminder that came due marks what it was set on. A message it stands
 * on says so over its name in the muted ink (`ChannelMessage`'s
 * `reminded`), and a feed card it brought back says so at its head in the
 * attention ink, as the card's other reasons are said
 * (`REMINDER_MARK_TONE`): the clock, Reminder, and after a muted
 * separator when it was for (`at`), in the words the Inbox's row says a
 * reminder's time in (`TIME_LOOK.DUE`: "3:04 PM", "Mon 9:00 AM", "Nov
 * 20"), so a reminder reads alike wherever it stands, and where it can be
 * let go of from there (`onRemove`), a × after it removes it, as an ask's ×
 * resolves the ask. The row itself, an
 * item put away until its reminder, says when it comes back in its age's
 * place (`ReminderDue`): the clock and the time in the accent's ink, heard
 * as a reminder.
 *
 * It is drawn in the Tailwind theme's utilities.
 */

import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import { GLYPH } from "../../icons/icons.js";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { TIME_LOOK, Time } from "../time/time.js";
import { Tooltip } from "../tooltip/hint.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

/** The inks a reminder's mark stands in: the muted one over a message, the attention one at a card's head beside its other reasons. */
export const REMINDER_MARK_TONE = {
  MUTED: "muted",
  ATTENTION: "attention",
} as const;

export type ReminderMarkTone = (typeof REMINDER_MARK_TONE)[keyof typeof REMINDER_MARK_TONE];

/** The clock's and Reminder's ink in each tone, the attention one in the emphasis weight, as a card's reason is drawn (`MetaReason`). */
const MARK_INK = {
  [REMINDER_MARK_TONE.MUTED]: "text-muted-foreground",
  [REMINDER_MARK_TONE.ATTENTION]: "font-ui-semibold text-attention",
} as const satisfies Record<ReminderMarkTone, string>;

/** A reminder that came due, as what it was set on says it: the clock and Reminder in `tone`'s ink, then when it was for (`at`) after a muted separator, where given, and the × that removes it (`onRemove`), where it can be removed from here. */
export function ReminderMark({
  at,
  now,
  tone = REMINDER_MARK_TONE.MUTED,
  onRemove,
}: {
  /** When the reminder was for; none says Reminder alone. */
  at?: number | undefined;
  /** What its time counts from; none counts from the window's minute. */
  now?: number | undefined;
  tone?: ReminderMarkTone | undefined;
  /** Removes the reminder, which the × after it presses; none draws no ×. */
  onRemove?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <span className="ui-reminder-mark inline-flex min-w-0 flex-none items-center gap-icon-gap-compact text-caption [&_svg]:size-ui-12">
      <span className={`inline-flex items-center gap-icon-gap-compact ${MARK_INK[tone]}`}>
        <GLYPH.TIME aria-hidden="true" />
        <ReplayUnmask>{REMIND_WORDS.DUE}</ReplayUnmask>
      </span>
      {at === undefined ? null : (
        <>
          <span className="text-muted-foreground" aria-hidden="true">
            ·
          </span>
          <Time
            at={at}
            look={TIME_LOOK.DUE}
            now={now}
            hint={false}
            className="text-muted-foreground"
          />
        </>
      )}
      {onRemove === undefined ? null : (
        // Note that the × stands in the line's own height, so a mark that offers it moves nothing under it.
        <span className="-my-ui-4 inline-flex">
          <Tooltip label={REMIND_WORDS.REMOVE}>
            <IconButton
              icon={<GLYPH.CLOSE />}
              label={REMIND_WORDS.REMOVE}
              size={BUTTON_SIZE.COMPACT}
              onClick={onRemove}
            />
          </Tooltip>
        </span>
      )}
    </span>
  );
}

/** When an item put away until a reminder comes back, in its row's age's place: the clock and the time in the accent's ink, heard as a reminder. */
export function ReminderDue({
  at,
  now,
}: {
  at: number;
  /** What its time counts from; none counts from the window's minute. */
  now?: number | undefined;
}): React.JSX.Element {
  return (
    <span className="ui-reminder-due inline-flex items-center gap-tight-gap text-accent-ink [&>svg]:size-caption-glyph">
      <GLYPH.TIME />
      <VisuallyHidden>{REMIND_WORDS.DUE}</VisuallyHidden>
      <Time at={at} look={TIME_LOOK.DUE} now={now} hint={false} />
    </span>
  );
}
