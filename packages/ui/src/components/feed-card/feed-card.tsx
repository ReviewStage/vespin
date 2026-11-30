/**
 * feed-card.tsx -- the card one entry of a feed stands in: a quiet head naming where it stands, its acts at the head's end, and what it holds under it.
 *
 * An Inbox feed lists entries from many places, a Manager's chat and many
 * tasks, so each card's head names its place, as a channel's line heads a
 * thread in Slack's Threads: the place's name alone, small, drawn as a
 * mention's pill (`InlineRef`'s pill look) with no glyph, face, or dot, a
 * press that opens it, its name in the muted ink. While something of the
 * entry is new to the reader (`unread`) the name stands in the emphasis
 * weight and the foreground ink. Where the entry needs the reader, an ask
 * waiting on them or a mention of them, as the Inbox's count counts it,
 * why stands right after the place's name in words (`need`, a
 * `MetaReason`), in the attention ink the count is drawn in, so the reader
 * finds what the count names: "Teammate invitations · Asked you". The entry's acts (Remind me, Mark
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
import { INLINE_REF_LOOK, INLINE_REF_TONE, InlineRef } from "../inline-ref/inline-ref.js";
import { INLINE_REF_FIT } from "../inline-ref/inline-ref-fit.js";
import { MetaReason } from "../meta-reason/meta-reason.js";
import { Skeleton } from "../skeleton/skeleton.js";

/**
 * PROTOTYPE (agent/prototype-inbox-ergonomics, never merged): how a card that
 * needs the reader is set apart beyond its reason words: an amber rail down
 * its leading edge, or a faint amber wash over its ground.
 */
export const FEED_CARD_TINT = {
  NONE: "none",
  RAIL: "rail",
  WASH: "wash",
} as const;

export type FeedCardTint = (typeof FEED_CARD_TINT)[keyof typeof FEED_CARD_TINT];

/** PROTOTYPE: each tint's classes on the card's inner frame. */
const TINT_CLASS = {
  [FEED_CARD_TINT.NONE]: "",
  [FEED_CARD_TINT.RAIL]:
    "before:pointer-events-none before:absolute before:inset-y-ui-12 before:left-0 before:w-[3px] before:rounded-r-full before:bg-attention before:content-['']",
  [FEED_CARD_TINT.WASH]: "bg-[color-mix(in_srgb,var(--ui-color-attention)_7%,transparent)]",
} as const satisfies Record<FeedCardTint, string>;

/** PROTOTYPE: the ring the keyboard's current card wears. */
const CURRENT_CLASS =
  "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1.5px_var(--ui-color-text-muted)] after:content-['']";

/** A feed card's frame: its head's row, and its body under it, which the card and its skeleton both stand in. */
function FeedCardFrame({
  head,
  inert,
  tint = FEED_CARD_TINT.NONE,
  current = false,
  children,
}: {
  head: ReactNode;
  inert?: boolean | undefined;
  tint?: FeedCardTint | undefined;
  current?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card
      as={CARD_ELEMENT.ARTICLE}
      look={CARD_LOOK.SURFACE}
      padding={CARD_PADDING.FLUSH}
      inert={inert}
      data-current={current ? "true" : undefined}
    >
      <div
        className={`ui-feed-card relative isolate rounded-[inherit] ${TINT_CLASS[tint]} ${current ? CURRENT_CLASS : ""}`}
      >
        <div className="ui-feed-card-head relative z-2 flex min-w-0 items-center gap-icon-gap px-card-head-inline pt-card-head-block">
          {head}
        </div>
        <div className="ui-feed-card-body flex min-w-0 flex-col gap-tight-gap px-card-head-inline pt-ui-2 pb-card-head-block">
          {children}
        </div>
      </div>
    </Card>
  );
}

/**
 * One entry of a feed in its card: `place` (the Manager's or the task's
 * name), which `onOpenPlace` opens, over `children`, the entry's messages;
 * what it needs of the reader (`need`) after the place, and `actions` at the
 * head's end.
 */
export function FeedCard({
  place,
  onOpenPlace,
  unread = false,
  need,
  actions,
  tint,
  current,
  children,
}: {
  /** PROTOTYPE: how the card is set apart while it needs the reader; none where it is not. */
  tint?: FeedCardTint | undefined;
  /** PROTOTYPE: whether the keyboard's j/k stand on this card. */
  current?: boolean | undefined;
  /** Where the entry stands: the Manager's name, or the task's. */
  place: string;
  /** Opens where the entry stands: the Manager's chat, or the task. */
  onOpenPlace: () => void;
  /** Whether something of the entry is new to the reader, which sets its place's name in the emphasis weight. */
  unread?: boolean | undefined;
  /** Why the entry needs the reader, in words such as "Asked you", said after the place in the attention ink; none where it needs nothing. */
  need?: string | undefined;
  /** The entry's acts at the head's end, such as Remind me and Mark as read; none where it offers none. */
  actions?: ReactNode;
  /** What the entry holds, its first message naming its own sender. */
  children: ReactNode;
}): React.JSX.Element {
  return (
    <FeedCardFrame
      tint={need === undefined ? FEED_CARD_TINT.NONE : tint}
      current={current}
      head={
        <>
          <span className="ui-feed-card-place flex min-w-0 flex-1 items-center gap-icon-gap-compact text-caption">
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              fit={INLINE_REF_FIT.LINE}
              tone={unread ? INLINE_REF_TONE.STRONG : INLINE_REF_TONE.QUIET}
              label={place}
              onPress={onOpenPlace}
              hint={false}
            />
            {need === undefined ? null : (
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
