/**
 * feed-card.tsx -- the card one entry of a feed stands in: a quiet head naming where it stands, its acts at the head's end, and what it holds under it.
 *
 * An Inbox feed lists entries from many places, a Manager's chat and many
 * tasks, so each card's head names its place, as a channel's line heads a
 * thread in Slack's Threads: the place's name, small, on a tinted band
 * across the card's top, led by its mark (`glyph`), the task's status or
 * the Manager's face, washing under the pointer as a byline does and
 * opening the place on a press. The band is tinted in the attention ink
 * while the card needs the reader and in the well's fill otherwise, so the
 * head alone says which. While something of the entry is new to the
 * reader (`unread`) the name stands in the emphasis weight. Where the entry needs the reader, an ask
 * waiting on them or a mention of them, as the Inbox's count counts it,
 * why stands right after the place's name in words (`need`, a
 * `MetaReason`), in the attention ink the count is drawn in, so the reader
 * finds what the count names: "Teammate invitations · Asked you". Where the
 * reason is a reminder come due (`reminder`), the head says it as every
 * reminder is said (`ReminderMark`), with when it was for: "Teammate
 * invitations · 🕘 Reminder · 3:04 PM ×", its × removing it. The entry's acts (Remind me, Mark
 * as read) stand at the head's end, handed in as nodes (`actions`). Under
 * the head stands what the entry holds (`children`), its first message
 * carrying its own sender, so a sender is named once, on its message. A
 * fold or a rule under that message stands at the message's text column
 * (`ps-channel-text`), the card's inset lined up with a `ChannelMessage`'s.
 *
 * It is drawn in the Tailwind theme's utilities.
 */

import type { ReactNode } from "react";
import { STATUS_TONE } from "../../status-tone.js";
import { CARD_ELEMENT, CARD_LOOK, CARD_PADDING, Card } from "../card/card.js";
import { INLINE_REF_LOOK, InlineRef } from "../inline-ref/inline-ref.js";
import { INLINE_REF_FIT } from "../inline-ref/inline-ref-fit.js";
import { REMINDER_MARK_TONE, ReminderMark } from "../message/reminder-mark.js";
import { MetaReason } from "../meta-reason/meta-reason.js";
import { Skeleton } from "../skeleton/skeleton.js";

/** A reminder come due as a card's head says it: when it was for, where known, and the act its × presses, which removes it, where it can be removed from the card. */
export interface FeedCardReminder {
  readonly at?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
}

/** A feed card's frame: its head's row, and its body under it, which the card and its skeleton both stand in, washed in the attention ink while the card needs the reader (`washed`) and ringed in the selected edge's neutral ink while the keyboard stands on it (`current`). */
function FeedCardFrame({
  head,
  inert,
  washed = false,
  current = false,
  children,
}: {
  head: ReactNode;
  inert?: boolean | undefined;
  washed?: boolean | undefined;
  current?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card
      as={CARD_ELEMENT.ARTICLE}
      look={CARD_LOOK.SURFACE}
      padding={CARD_PADDING.FLUSH}
      inert={inert}
    >
      <div
        className={`ui-feed-card relative isolate rounded-card ${washed ? "bg-attention-wash" : ""}`}
        aria-current={current ? "true" : undefined}
      >
        <div
          className={`ui-feed-card-head relative z-2 flex min-w-0 items-center gap-icon-gap rounded-t-card border-b border-card-edge px-card-head-inline py-ui-6 ${washed ? "bg-attention-tint" : "bg-well"}`}
        >
          {head}
        </div>
        <div className="ui-feed-card-body flex min-w-0 flex-col gap-tight-gap px-card-head-inline pt-ui-2 pb-card-head-block">
          {children}
        </div>
        {/* Note that the keyboard's ring is drawn over the head and body, since the head's band is opaque and would cover an inset ring on the card itself. */}
        {current ? (
          <span
            className="ui-feed-card-edge pointer-events-none absolute inset-0 z-3 rounded-card shadow-selected-edge"
            aria-hidden="true"
          />
        ) : null}
      </div>
    </Card>
  );
}

/**
 * One entry of a feed in its card: `place` (the Manager's or the task's
 * name) on its head's band, led by `glyph`, which `onOpenPlace` opens, over `children`, the entry's messages;
 * what it needs of the reader (`need`) after the place, which also washes
 * the card faintly in the attention ink, and `actions` at the head's end.
 */
export function FeedCard({
  place,
  glyph,
  onOpenPlace,
  unread = false,
  need,
  reminder,
  actions,
  current,
  children,
}: {
  /** Where the entry stands: the Manager's name, or the task's. */
  place: string;
  /** The mark its place's chip leads with, as a mention of the place leads with it: the task's status, or the Manager's face; none for the name alone. */
  glyph?: ReactNode;
  /** Opens where the entry stands: the Manager's chat, or the task. */
  onOpenPlace: () => void;
  /** Whether something of the entry is new to the reader, which sets its place's name in the emphasis weight. */
  unread?: boolean | undefined;
  /** Why the entry needs the reader, in words such as "Asked you", said after the place in the attention ink; none where it needs nothing. */
  need?: string | undefined;
  /** The reader's reminder come due, where it is why the entry needs them, said in `need`'s place with when it was for. */
  reminder?: FeedCardReminder | undefined;
  /** The entry's acts at the head's end, such as Remind me and Mark as read; none where it offers none. */
  actions?: ReactNode;
  /** Whether the keyboard stands on the card, which rings it in a neutral ink rather than the focus ring's copper, which reads as attention. */
  current?: boolean | undefined;
  /** What the entry holds, its first message naming its own sender. */
  children: ReactNode;
}): React.JSX.Element {
  return (
    <FeedCardFrame
      washed={need !== undefined || reminder !== undefined}
      current={current}
      head={
        <>
          <span
            className={`ui-feed-card-place flex min-w-0 flex-1 items-center gap-icon-gap-compact text-caption ${unread ? "font-ui-semibold" : ""}`}
          >
            <InlineRef
              look={INLINE_REF_LOOK.WASH}
              fit={INLINE_REF_FIT.LINE}
              glyph={glyph}
              label={place}
              onPress={onOpenPlace}
              hint={false}
            />
            {reminder === undefined ? null : (
              <>
                <span className="text-muted-foreground" aria-hidden="true">
                  ·
                </span>
                <ReminderMark
                  at={reminder.at}
                  tone={REMINDER_MARK_TONE.ATTENTION}
                  onRemove={reminder.onRemove}
                />
              </>
            )}
            {need === undefined || reminder !== undefined ? null : (
              <MetaReason reason={{ words: need, tone: STATUS_TONE.ATTENTION }} />
            )}
          </span>
          {actions === undefined || actions === null ? null : (
            <span className="ui-feed-card-actions flex flex-none items-center gap-ui-2">
              {actions}
            </span>
          )}
        </>
      }
    >
      {children}
    </FeedCardFrame>
  );
}

/**
 * A card of a feed while its entries are read, drawn in the card's own
 * frame: its head's place as a block of `place`'s width, and under it what
 * the entry will hold (`children`), its messages' own skeletons.
 */
export function FeedCardSkeleton({
  place,
  children,
}: {
  /** How wide the place's name stands, as a share of the head or a length. */
  place: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <FeedCardFrame head={<Skeleton width={place} />} inert>
      {children}
    </FeedCardFrame>
  );
}
