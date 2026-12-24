import type { TaskStatus } from "@repo/features/task-wire";
import { type MouseEvent, type ReactNode, type Ref, useState } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { TaskStatusMark } from "../../marks/task-marks.js";
import { STATUS_TONE } from "../../status-tone.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { CARD_ELEMENT, CARD_LOOK, CARD_PADDING, Card } from "../card/card.js";
import {
  DisclosureChevron,
  pressOnBareGround,
  useDisclosureFound,
} from "../disclosure/disclosure.js";
import type { DropTargetHandlers } from "../drop-target/use-drop-target.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { INLINE_REF_LOOK, InlineRef } from "../inline-ref/inline-ref.js";
import { INLINE_REF_FIT } from "../inline-ref/inline-ref-fit.js";
import { KeptShownWithin } from "../kept-pane/kept-pane.js";
import { REMINDER_MARK_TONE, ReminderMark } from "../message/reminder-mark.js";
import { MetaReasonWords } from "../meta-reason/meta-reason.js";
import { OneLine } from "../one-line/one-line.js";
import { Skeleton } from "../skeleton/skeleton.js";
import { Tooltip } from "../tooltip/hint.js";

export interface FeedCardReminder {
  readonly at?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
}

export interface FeedCardStanding {
  readonly status: TaskStatus;
  readonly label: string;
  readonly settled?: string | undefined;
}

export interface FeedCardFold {
  readonly open: boolean;
  readonly onToggle: () => void;
}

const NO_TOGGLE = (): void => undefined;

export const FEED_CARD_FOLD_WORDS = {
  SHOW: "Show thread",
  HIDE: "Hide thread",
} as const;

export function StandingMark({ standing }: { standing: FeedCardStanding }): React.JSX.Element {
  return (
    <span
      className="ui-feed-card-standing inline-grid size-ui-24 flex-none place-items-center [&>svg]:size-control-icon"
      role="img"
      aria-label={standing.label}
    >
      <TaskStatusMark status={standing.status} />
    </span>
  );
}

function FoldToggle({ fold }: { fold: FeedCardFold }): React.JSX.Element {
  const label = fold.open ? FEED_CARD_FOLD_WORDS.HIDE : FEED_CARD_FOLD_WORDS.SHOW;

  return (
    <span className="contents" data-feed-card-fold="">
      <Tooltip label={label}>
        <IconButton
          icon={<DisclosureChevron open={fold.open} />}
          label={label}
          size={BUTTON_SIZE.COMPACT}
          aria-expanded={fold.open}
          onClick={fold.onToggle}
        />
      </Tooltip>
    </span>
  );
}

function foldPress(event: MouseEvent<HTMLElement>, toggle: () => void): void {
  if (!pressOnBareGround(event)) return;

  if (window.getSelection()?.isCollapsed === false) return;

  event.stopPropagation();
  toggle();
}

function cardPress(event: MouseEvent<HTMLElement>, onPress: () => void): void {
  if (event.defaultPrevented) return;

  if (!pressOnBareGround(event)) return;

  if (window.getSelection()?.isCollapsed === false) return;

  onPress();
}

export interface FeedCardDrop {
  readonly target: DropTargetHandlers;
  readonly overlay: ReactNode;
}

function FeedCardFrame({
  head,
  inert,
  washed = false,
  current = false,
  fold,
  onPress,
  body,
  drop,
  children,
}: {
  head: ReactNode;
  inert?: boolean | undefined;
  washed?: boolean | undefined;
  current?: boolean | undefined;
  fold?: FeedCardFold | undefined;
  onPress?: (() => void) | undefined;
  body?: { readonly drawn: boolean; readonly rest: Ref<HTMLDivElement> } | undefined;
  drop?: FeedCardDrop | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const folded = fold !== undefined && !fold.open;
  const drawn = body?.drawn ?? !folded;
  const [kept, setKept] = useState(!folded);

  if (!folded && !kept) setKept(true);

  return (
    <Card
      as={CARD_ELEMENT.ARTICLE}
      look={CARD_LOOK.SURFACE}
      padding={CARD_PADDING.FLUSH}
      inert={inert}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the card's bare ground opens its subject for the pointer alone; controls inside hold the keyboard's. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key on a control inside reaches it as a click, which the card leaves to the control. */}
      <div
        className={`ui-feed-card relative isolate rounded-card ${washed ? "bg-attention-wash" : ""} ${onPress !== undefined && fold === undefined ? "cursor-press" : ""}`}
        aria-current={current ? "true" : undefined}
        data-folded={folded ? "true" : undefined}
        onClick={onPress === undefined ? undefined : (event) => cardPress(event, onPress)}
        {...(folded ? undefined : drop?.target)}
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the head's bare ground folds as its chevron does, for the pointer alone; the chevron is the keyboard's. */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key on a control inside reaches it as a click, which the head leaves to the control. */}
        <div
          className={`ui-feed-card-head relative flex min-w-0 items-start gap-ui-8 px-card-head-inline py-ui-6 ${folded ? "rounded-card" : "rounded-t-card"} ${fold === undefined ? "" : "cursor-press"} ${washed ? "bg-attention-tint" : "bg-muted"}`}
          onClick={fold === undefined ? undefined : (event) => foldPress(event, fold.onToggle)}
        >
          {head}
        </div>
        {drawn || kept ? (
          <div hidden={!drawn}>
            <div ref={body?.rest} className="ui-feed-card-rest">
              <div className="ui-feed-card-body flex min-w-0 flex-col gap-tight-gap border-t border-card-edge px-card-head-inline pt-ui-2 pb-card-head-block">
                <KeptShownWithin shown={!folded}>{children}</KeptShownWithin>
              </div>
            </div>
          </div>
        ) : null}
        {current ? (
          <span
            className="ui-feed-card-edge pointer-events-none absolute inset-0 z-3 rounded-card shadow-selected-edge"
            aria-hidden="true"
          />
        ) : null}
        {folded ? null : drop?.overlay}
      </div>
    </Card>
  );
}

const HEAD_PART = "relative flex min-h-ui-24 min-w-0 items-center gap-icon-gap-compact";

const HEAD_PART_FIT = {
  WHOLE: "max-w-full flex-none",
  HALF: "max-w-1/2 flex-none",
  CLIPPED: "max-w-max flex-[1_1_calc(var(--spacing-ui-96)+var(--spacing-ui-24))]",
} as const;

const BEFORE_MARK = "-me-[calc(var(--spacing-icon-gap-compact)+var(--spacing-ui-2))]";

function HeadSeparator(): React.JSX.Element {
  return (
    <span
      className="absolute right-full me-icon-gap-compact font-ui-regular text-muted-foreground"
      aria-hidden="true"
    >
      ·
    </span>
  );
}

function FeedCardMeta({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <span className={`ui-feed-card-meta ${HEAD_PART} ${HEAD_PART_FIT.WHOLE}`}>
      <HeadSeparator />
      {children}
    </span>
  );
}

function FeedCardGlyph({ children }: { children?: ReactNode }): React.JSX.Element {
  return (
    <span className="ui-feed-card-glyph inline-flex w-channel-avatar flex-none justify-center">
      {children === undefined || children === null ? null : (
        <GlyphSlot ink={GLYPH_INK.INHERIT} size={ICON_SIZE.SMALL} line>
          {children}
        </GlyphSlot>
      )}
    </span>
  );
}

function FeedCardPlace({
  unread,
  children,
}: {
  unread: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={`ui-feed-card-place -ms-icon-gap-compact flex min-w-0 flex-1 flex-wrap items-center gap-x-[calc(2*var(--spacing-icon-gap-compact)+var(--spacing-ui-2))] overflow-x-clip ps-icon-gap-compact text-caption ${unread ? "font-ui-semibold" : ""}`}
    >
      {children}
    </span>
  );
}

export function FeedCard({
  place,
  placeMark,
  title,
  titleWords,
  glyph,
  onOpenPlace,
  unread = false,
  need,
  mark,
  reminder,
  actions,
  current,
  settled,
  fold,
  onPress,
  drop,
  children,
}: {
  place: string;
  placeMark?: ReactNode;
  title?: ReactNode;
  titleWords?: string | undefined;
  glyph?: ReactNode;
  onOpenPlace?: (() => void) | undefined;
  unread?: boolean | undefined;
  need?: string | undefined;
  mark?: ReactNode;
  reminder?: FeedCardReminder | undefined;
  actions?: ReactNode;
  current?: boolean | undefined;
  settled?: string | undefined;
  fold?: FeedCardFold | undefined;
  onPress?: (() => void) | undefined;
  drop?: FeedCardDrop | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const found = useDisclosureFound<HTMLDivElement>(
    { open: fold?.open ?? true, toggle: fold?.onToggle ?? NO_TOGGLE },
    fold !== undefined,
  );

  const marked = mark !== undefined && mark !== null;
  const beforeMark = marked ? BEFORE_MARK : "";

  const shown =
    fold === undefined ? undefined : { open: found.state.open, onToggle: found.state.toggle };

  return (
    <FeedCardFrame
      washed={reminder !== undefined}
      current={current}
      fold={shown}
      onPress={onPress}
      body={found}
      drop={drop}
      head={
        <>
          <FeedCardGlyph>{glyph}</FeedCardGlyph>
          <FeedCardPlace unread={unread}>
            <span
              className={`ui-feed-card-place-ref ${HEAD_PART} ${title === undefined ? `${HEAD_PART_FIT.CLIPPED} ${beforeMark}` : HEAD_PART_FIT.HALF}`}
            >
              <InlineRef
                look={INLINE_REF_LOOK.WASH}
                fit={INLINE_REF_FIT.LINE}
                label={place}
                onPress={onOpenPlace}
                hint={false}
              />
              {placeMark}
            </span>
            {title === undefined ? null : (
              <span className={`${HEAD_PART} ${HEAD_PART_FIT.CLIPPED} ${beforeMark}`}>
                <HeadSeparator />
                <OneLine className="ui-feed-card-title text-foreground" words={titleWords}>
                  {title}
                </OneLine>
              </span>
            )}
            {marked ? (
              <span className={`ui-feed-card-mark ${HEAD_PART} ${HEAD_PART_FIT.WHOLE}`}>
                {mark}
              </span>
            ) : null}
            {reminder === undefined ? null : (
              <FeedCardMeta>
                <ReminderMark
                  at={reminder.at}
                  tone={REMINDER_MARK_TONE.ATTENTION}
                  onRemove={reminder.onRemove}
                />
              </FeedCardMeta>
            )}
            {need === undefined || reminder !== undefined ? null : (
              <FeedCardMeta>
                <MetaReasonWords reason={{ words: need, tone: STATUS_TONE.ATTENTION }} />
              </FeedCardMeta>
            )}
            {settled === undefined || need !== undefined || reminder !== undefined ? null : (
              <FeedCardMeta>
                <MetaReasonWords reason={{ words: settled, tone: STATUS_TONE.NEUTRAL }} />
              </FeedCardMeta>
            )}
          </FeedCardPlace>
          {(actions === undefined || actions === null) && fold === undefined ? null : (
            <span className="ui-feed-card-actions flex flex-none items-center gap-ui-2">
              {actions}
              {shown === undefined ? null : <FoldToggle fold={shown} />}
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
    <FeedCardFrame
      head={
        <>
          <FeedCardGlyph />
          <FeedCardPlace unread={false}>
            <Skeleton width={place} />
          </FeedCardPlace>
        </>
      }
      inert
    >
      {children}
    </FeedCardFrame>
  );
}
