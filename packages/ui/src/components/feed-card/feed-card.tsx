import type { ReactNode } from "react";
import { STATUS_TONE } from "../../status-tone.js";
import { Badge } from "../badge/badge.js";
import { CARD_ELEMENT, CARD_LOOK, CARD_PADDING, Card } from "../card/card.js";
import { INLINE_REF_LOOK, InlineRef } from "../inline-ref/inline-ref.js";
import { INLINE_REF_FIT } from "../inline-ref/inline-ref-fit.js";
import { REMINDER_MARK_TONE, ReminderMark } from "../message/reminder-mark.js";
import { MetaReason } from "../meta-reason/meta-reason.js";
import { Skeleton } from "../skeleton/skeleton.js";

export interface FeedCardReminder {
  readonly at?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
}

/** The words of a card's count of replies that landed since its list was laid. */
function freshWords(count: number, more: boolean): string {
  return more ? `${count}+ new` : `${count} new`;
}

function FeedCardFrame({
  head,
  inert,
  washed = false,
  current = false,
  faded = false,
  children,
}: {
  head: ReactNode;
  inert?: boolean | undefined;
  washed?: boolean | undefined;
  current?: boolean | undefined;
  faded?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card
      as={CARD_ELEMENT.ARTICLE}
      look={CARD_LOOK.SURFACE}
      padding={CARD_PADDING.FLUSH}
      inert={inert}
      className={faded ? "opacity-read hover:opacity-100 focus-within:opacity-100" : undefined}
      data-faded={faded ? "true" : undefined}
    >
      <div
        className={`ui-feed-card relative isolate rounded-card ${washed ? "bg-attention-wash" : ""}`}
        aria-current={current ? "true" : undefined}
      >
        <div
          className={`ui-feed-card-head relative flex min-w-0 items-center gap-icon-gap rounded-t-card border-b border-card-edge px-card-head-inline py-ui-6 ${washed ? "bg-attention-tint" : "bg-muted"}`}
        >
          {head}
        </div>
        <div className="ui-feed-card-body flex min-w-0 flex-col gap-tight-gap px-card-head-inline pt-ui-2 pb-card-head-block">
          {children}
        </div>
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

export function FeedCard({
  place,
  glyph,
  onOpenPlace,
  unread = false,
  need,
  reminder,
  actions,
  current,
  faded,
  fresh,
  freshMore = false,
  children,
}: {
  place: string;
  glyph?: ReactNode;
  onOpenPlace: () => void;
  unread?: boolean | undefined;
  need?: string | undefined;
  reminder?: FeedCardReminder | undefined;
  actions?: ReactNode;
  current?: boolean | undefined;
  /** Read since the list was laid, kept in its place until the list is brought up to date: drawn faded, whole again under the pointer or focus. */
  faded?: boolean | undefined;
  /** How many replies landed on it since the list was laid; none or 0 draws no count. */
  fresh?: number | undefined;
  /** Whether more replies may have landed than `fresh`, drawn "N+ new". */
  freshMore?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <FeedCardFrame
      washed={need !== undefined || reminder !== undefined}
      current={current}
      faded={faded}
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
            {fresh === undefined || fresh <= 0 ? null : (
              <Badge tone={STATUS_TONE.ATTENTION} lit>
                {freshWords(fresh, freshMore)}
              </Badge>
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

export function FeedCardSkeleton({
  place,
  children,
}: {
  place: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <FeedCardFrame head={<Skeleton width={place} />} inert>
      {children}
    </FeedCardFrame>
  );
}
