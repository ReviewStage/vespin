import {
  Badge,
  BUTTON_SIZE,
  CARD_ELEMENT,
  CARD_LOOK,
  CARD_PADDING,
  Card,
  DisclosureChevron,
  type DropTargetHandlers,
  GLYPH_INK,
  GlyphSlot,
  GROUND_PRESS_REACH,
  GroundPress,
  IconButton,
  INLINE_REF_FIT,
  INLINE_REF_LOOK,
  InlineRef,
  KeptShownWithin,
  MetaReasonWords,
  OneLine,
  Skeleton,
  STATUS_TONE,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  Tooltip,
  useDisclosureFound,
} from "@repo/ui";
import { ICON_SIZE } from "@repo/ui/icons";
import { createContext, type ReactNode, type Ref, useContext, useState } from "react";
import { REMINDER_MARK_TONE, ReminderMark } from "./tasks/reminder-mark.js";

interface FeedCardReminder {
  readonly at?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
}

export interface FeedCardFold {
  readonly open: boolean;
  readonly onToggle: () => void;
}

export const FEED_CARD_LOOK = {
  CARD: "card",
  MAIL: "mail",
} as const;

type FeedCardLook = (typeof FEED_CARD_LOOK)[keyof typeof FEED_CARD_LOOK];

export const FeedCardLookContext = createContext<FeedCardLook>(FEED_CARD_LOOK.CARD);

export const MailThreadCornerContext = createContext<ReactNode>(null);

const NO_TOGGLE = (): void => undefined;

const FEED_CARD_FOLD_WORDS = {
  SHOW: "Show thread",
  HIDE: "Hide thread",
} as const;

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

interface FeedCardDrop {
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
      <GroundPress
        className={`ui-feed-card relative isolate rounded-card ${washed ? "bg-attention-wash" : ""} ${onPress !== undefined && fold === undefined ? "cursor-press" : ""}`}
        aria-current={current ? "true" : undefined}
        data-folded={folded ? "true" : undefined}
        onPress={onPress}
        {...(folded ? undefined : drop?.target)}
      >
        <GroundPress
          className={`ui-feed-card-head relative flex min-w-0 items-start gap-ui-8 px-card-head-inline py-ui-6 ${folded ? "rounded-card" : "rounded-t-card"} ${fold === undefined ? "" : "cursor-press"} ${washed ? "bg-attention-tint" : "bg-muted"}`}
          reach={GROUND_PRESS_REACH.HELD}
          onPress={fold?.onToggle}
        >
          {head}
        </GroundPress>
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
      </GroundPress>
    </Card>
  );
}

const HEAD_PART = "relative flex min-h-ui-24 min-w-0 items-center gap-icon-gap-compact";

const HEAD_PART_FIT = {
  WHOLE: "max-w-full flex-none",
  HALF: "max-w-1/2 flex-none",
  CLIPPED: "max-w-max flex-[1_1_var(--spacing-ui-96)]",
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

interface FeedCardProps {
  readonly place: string;
  readonly placeMark?: ReactNode;
  readonly title?: ReactNode;
  readonly titleWords?: string | undefined;
  readonly glyph?: ReactNode;
  readonly onOpenPlace?: (() => void) | undefined;
  readonly unread?: boolean | undefined;
  readonly need?: string | undefined;
  readonly mark?: ReactNode;
  readonly reminder?: FeedCardReminder | undefined;
  readonly actions?: ReactNode;
  readonly current?: boolean | undefined;
  readonly settled?: string | undefined;
  readonly fold?: FeedCardFold | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly drop?: FeedCardDrop | undefined;
  readonly children: ReactNode;
}

function MailThread({
  place,
  title,
  need,
  mark,
  reminder,
  actions,
  settled,
  drop,
  children,
}: FeedCardProps): React.JSX.Element {
  const corner = useContext(MailThreadCornerContext);

  return (
    <GroundPress
      className="mail-thread relative flex min-w-0 flex-col gap-control-gap"
      onPress={undefined}
      {...drop?.target}
    >
      <div className="flex min-w-0 items-start gap-control-gap">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-control-gap gap-y-tight-gap">
          <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.DIALOG} className="min-w-0">
            {title ?? place}
          </Text>
          {mark}
          {reminder === undefined ? null : (
            <ReminderMark
              at={reminder.at}
              tone={REMINDER_MARK_TONE.ATTENTION}
              onRemove={reminder.onRemove}
            />
          )}
          {need === undefined || reminder !== undefined ? null : (
            <Badge tone={STATUS_TONE.ATTENTION}>{need}</Badge>
          )}
          {settled === undefined || need !== undefined || reminder !== undefined ? null : (
            <Badge>{settled}</Badge>
          )}
          {actions}
        </div>
        {corner}
      </div>
      <div className="flex min-w-0 flex-col gap-tight-gap">{children}</div>
      {drop?.overlay}
    </GroundPress>
  );
}

export function FeedCard(props: FeedCardProps): React.JSX.Element {
  return useContext(FeedCardLookContext) === FEED_CARD_LOOK.MAIL ? (
    <MailThread {...props} />
  ) : (
    <BoxedCard {...props} />
  );
}

function BoxedCard({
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
}: FeedCardProps): React.JSX.Element {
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
