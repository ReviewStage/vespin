import type { AgentSummary, ListedAgent } from "@repo/features/agent-wire";
import type { FileChip } from "@repo/features/attachment-model";
import { isVideoType } from "@repo/features/conversation-picture-wire";
import { filesMarked } from "@repo/features/file-marker";
import { cardPutOff, DECK_START, deckCardAsk, deckView } from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { FEED_ENTRY, type FeedManagerThread } from "@repo/features/inbox-feed-model";
import {
  holderName,
  type InboxAnyHolder,
  inboxLatestMarkdown,
  inboxPreviewMarkdown,
} from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { dismissedWords } from "@repo/features/inbox-write-words";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { ManagerThreadMessage } from "@repo/features/manager-threads-live";
import type { MessageFileChip } from "@repo/features/message-files";
import { mediaCommentReplyOf } from "@repo/features/transcript-lines";
import { APP_COMMAND, commandKeys, type KeyedCommand } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  EmptyState,
  FoldingButton,
  type FoldingButtonHint,
  INLINE_REF_TONE,
  InlineRefToneScope,
  LIST_INSET,
  LIST_ROW_CURRENT,
  LIST_ROW_CURRENT_LOOK,
  LIST_ROW_INK,
  LIST_ROW_LEADING_AT,
  LIST_ROW_META,
  List,
  ListRow,
  NewAboveFrame,
  OneLine,
  PAGER_AXIS,
  Pager,
  ROVING_STOP,
  ScrollArea,
  SIDE_SPLIT_AT,
  SideSplit,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Tooltip,
  UnreadMark,
  useDropTarget,
  useNearView,
  useSideSplit,
} from "@repo/ui";
import { GLYPH, MailIcon, MailOpenIcon } from "@repo/ui/icons";
import { PICTURE_STATE, pictureStateOf } from "@repo/ui/picture-read";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQueries } from "@tanstack/react-query";
import { AnimatePresence, type HTMLMotionProps, LazyMotion, MotionConfig } from "motion/react";
import {
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useAppCommand } from "../app-commands.js";
import { FEED_CARD_LOOK, FeedCardLookContext, MailThreadCornerContext } from "../feed-card.js";
import type { InboxMailThread } from "../inbox-route.js";
import { loadDomMax } from "../load-dom-max.js";
import { type PictureReader, pictureQuery } from "../picture-query.js";
import { revealWithin } from "../scroll-within.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { Time } from "../time.js";
import { lineSubject } from "./agent-ref.js";
import { chatFileChips } from "./chat-file-chips.js";
import { AgentFace } from "./feed-message.js";
import { DROPPED_KINDS, handDrop, handedOf } from "./handed-drops.js";
import { deckCardLater, laterDeckCard } from "./inbox-deck-done.js";
import { entryHolding, InboxFocusCard, toggleEntryRead, useReadWhileShown } from "./inbox-feed.js";
import { useInboxStanding } from "./inbox-item-parts.js";
import {
  MAIL_LATEST,
  MAIL_START,
  MAIL_STEP,
  type MailHold,
  type MailPick,
  type MailStep,
  mailChatWriter,
  mailHeld,
  mailHoldOf,
  mailLatest,
  mailListed,
  mailPicked,
  mailPickOf,
  mailStep,
} from "./inbox-mail-model.js";
import { INBOX_ZERO_VIEW, InboxZero } from "./inbox-zero.js";
import { MediaCommentChip } from "./line-cards.js";
import { type ManagerNameOf, useManagerNameOf } from "./manager-name.js";
import { useItemLaters, useMessageLaters } from "./message-later.js";
import { clippedLineFiles, SentMessageWords } from "./skill-chip.js";
import { useFeedTitle } from "./stored-title.js";
import { AgentPlaceMentions, HolderPlaceMentions } from "./task-mentions.js";
import type { AgentsControl } from "./use-agents.js";
import {
  type InboxDeckCard,
  type InboxDeckHostProps,
  useInboxDeckHost,
} from "./use-inbox-deck-host.js";

const MAIL_WORDS = {
  LIST: "Inbox threads",
  RESIZE: "Resize the thread list",
  BACK: "Threads",
  BACK_PLACE: "the thread list",
  DISMISS: "Dismiss",
  MARK_READ: "Mark read",
  MARK_UNREAD: "Mark unread",
  LATER: "Later",
  PREVIOUS: "Previous thread",
  NEXT: "Next thread",
  FAILED_TITLE: "Couldn't load your Inbox",
  NONE_OPEN: "Choose a thread",
  RETRY: "Try again",
} as const;

function hintKeyed(label: string, command: KeyedCommand): FoldingButtonHint {
  return function KeyedHint({ children }) {
    return (
      <Tooltip label={label} keys={commandKeys(command)}>
        {children}
      </Tooltip>
    );
  };
}

const MarkReadHint = hintKeyed(MAIL_WORDS.MARK_READ, APP_COMMAND.TOGGLE_READ);
const MarkUnreadHint = hintKeyed(MAIL_WORDS.MARK_UNREAD, APP_COMMAND.TOGGLE_READ);
const LaterHint = hintKeyed(MAIL_WORDS.LATER, APP_COMMAND.REMIND_ME);

const LIST_BOUNDS = { MIN: 240, MAX: 520, DEFAULT: 340 } as const;

const DETAIL_MIN = 360;

const ROW_SELECTOR = "[data-place-key]";

const ROW_SLIDE = 12;

const ROW_GLIDE = { duration: 0.2, ease: "easeOut" } as const;

const ROW_MOTION = {
  layout: "position",
  initial: { opacity: 0, x: -ROW_SLIDE },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: ROW_SLIDE },
} as const satisfies HTMLMotionProps<"li">;

function rowOf(list: HTMLElement | null, key: string): HTMLElement | undefined {
  if (list === null) return undefined;

  return (
    Array.from(list.querySelectorAll<HTMLElement>(ROW_SELECTOR)).find(
      (row) => row.dataset["placeKey"] === key,
    ) ?? undefined
  );
}

function cardAgentId(card: InboxDeckCard): string {
  return card.kind === FEED_ENTRY.MANAGER_THREAD ? card.thread.agentId : card.item.agentId;
}

function senderName(
  card: InboxDeckCard,
  listed: ListedAgent | undefined,
  agents: readonly AgentSummary[] | undefined,
  models: AgentsControl["models"],
  nameOf: ManagerNameOf,
): string {
  if (listed !== undefined) return nameOf(listed, models);

  if (card.kind === FEED_ENTRY.MANAGER_THREAD) {
    return card.thread.managerTitle ?? card.thread.root.authorName;
  }

  const held = agents?.find((each) => each.id === card.item.agentId);

  return held === undefined || held.title === null ? holderName(card.holder) : nameOf(held, models);
}

function SenderFace({
  card,
  listed,
  name,
  models,
  readerId,
}: {
  card: InboxDeckCard;
  listed: ListedAgent | undefined;
  name: string;
  models: AgentsControl["models"];
  readerId: string | undefined;
}): React.JSX.Element {
  const nameOf = useManagerNameOf();
  const known = listed?.face;
  const face = card.kind === FEED_ENTRY.MANAGER_THREAD ? (card.thread.managerFace ?? known) : known;
  const subject = listed === undefined ? undefined : lineSubject(listed, models, readerId, nameOf);

  return <AgentFace face={face} subject={subject} name={name} />;
}

const PREVIEW_CHARS = 160;

function hasThumbnail(mediaType: string): boolean {
  return mediaType.startsWith("image/") || isVideoType(mediaType);
}

function previewChips(
  files: readonly MessageFileChip[],
  near: boolean,
): readonly MessageFileChip[] {
  return files.map(({ name, mediaType, url, pictureId }) =>
    near && hasThumbnail(mediaType)
      ? { name, mediaType, url, ...(pictureId === undefined ? undefined : { pictureId }) }
      : { name, mediaType, url: "" },
  );
}

function TaskPreview({
  holder,
  item,
  readerId,
  near,
  readImage,
  markdown = inboxPreviewMarkdown,
}: {
  holder: InboxAnyHolder;
  item: InboxRow;
  readerId: string | undefined;
  near: boolean;
  readImage: PictureReader;
  markdown?: typeof inboxPreviewMarkdown;
}): React.JSX.Element {
  const { nameOf } = useInboxStanding({ holder, item }, readerId);
  const { messageId, words, files } = markdown(item, nameOf);

  const onLine = new Set(
    clippedLineFiles(words, files, PREVIEW_CHARS).map((file) => file.attachmentId),
  );

  const urls = useQueries({
    queries: files.map((file) => ({
      ...pictureQuery(item.id, file.attachmentId, readImage),
      enabled: near && hasThumbnail(file.mediaType) && onLine.has(file.attachmentId),
    })),
    combine: (results) =>
      results.map((result) => {
        const state = pictureStateOf(result.data);

        return state.kind === PICTURE_STATE.READY ? state.url : "";
      }),
  });

  const chips = files.map(
    ({ name, mediaType }, at): FileChip => ({ name, mediaType, url: urls[at] ?? "" }),
  );

  return (
    <SentMessageWords
      agentId={item.agentId}
      messageId={messageId}
      files={chips}
      words={words}
      clip={PREVIEW_CHARS}
    />
  );
}

function ThreadPreview({
  message,
  readerId,
  near,
}: {
  message: ManagerThreadMessage;
  readerId: string | undefined;
  near: boolean;
}): React.JSX.Element {
  const files = previewChips(chatFileChips(message), near);

  const reply =
    message.authorKind === MANAGER_CHAT_AUTHOR.AGENT
      ? mediaCommentReplyOf(message.text)
      : undefined;

  const writer = mailChatWriter(message, readerId);

  const said = filesMarked(
    (reply?.words ?? message.text).trim(),
    files.map((file) => file.name),
  );

  const words = writer === undefined ? said : `${writer}: ${said}`;

  const drawn = (
    <SentMessageWords
      agentId={message.agentId}
      messageId={message.id}
      files={files}
      words={words}
      clip={PREVIEW_CHARS}
    />
  );

  if (reply === undefined) return drawn;

  return (
    <span className="inline-flex items-baseline gap-tight-gap">
      <span>
        <MediaCommentChip reply={reply} agentId={message.agentId} near={near} />
      </span>
      {drawn}
    </span>
  );
}

function ManagerThreadPreview({
  card,
  readerId,
  near,
  readImage,
}: {
  card: FeedManagerThread<InboxAnyHolder, InboxRow>;
  readerId: string | undefined;
  near: boolean;
  readImage: PictureReader;
}): React.JSX.Element {
  const latest = mailLatest(card);

  return latest.kind === MAIL_LATEST.ASK ? (
    <TaskPreview
      holder={latest.holder}
      item={latest.item}
      readerId={readerId}
      near={near}
      readImage={readImage}
      markdown={inboxLatestMarkdown}
    />
  ) : (
    <ThreadPreview message={latest.message} readerId={readerId} near={near} />
  );
}

function Preview({
  card,
  readerId,
  readImage,
}: {
  card: InboxDeckCard;
  readerId: string | undefined;
  readImage: PictureReader;
}): React.JSX.Element {
  const [place, { near }] = useNearView();

  return (
    <OneLine>
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.SOFT}>
        <ReplayPrivate>
          <InlineRefToneScope tone={INLINE_REF_TONE.SOFT}>
            <span ref={place}>
              {card.kind === FEED_ENTRY.TASK_THREAD ? (
                <TaskPreview
                  holder={card.holder}
                  item={card.item}
                  readerId={readerId}
                  near={near}
                  readImage={readImage}
                />
              ) : (
                <ManagerThreadPreview
                  card={card}
                  readerId={readerId}
                  near={near}
                  readImage={readImage}
                />
              )}
            </span>
          </InlineRefToneScope>
        </ReplayPrivate>
      </Text>
    </OneLine>
  );
}

function CardMentions({
  card,
  manager,
  children,
}: {
  card: InboxDeckCard;
  manager: ListedAgent | undefined;
  children: ReactNode;
}): React.JSX.Element {
  if (card.kind === FEED_ENTRY.TASK_THREAD) {
    return <HolderPlaceMentions holder={card.holder}>{children}</HolderPlaceMentions>;
  }

  if (manager === undefined) return <>{children}</>;

  return <AgentPlaceMentions agent={manager}>{children}</AgentPlaceMentions>;
}

function ThreadRow({
  card,
  order,
  current,
  agents,
  models,
  readerId,
  readImage,
  onPick,
}: {
  card: InboxDeckCard;
  order: string;
  current: boolean;
  agents: readonly AgentSummary[] | undefined;
  models: AgentsControl["models"];
  readerId: string | undefined;
  readImage: PictureReader;
  onPick: (key: string) => void;
}): React.JSX.Element {
  const nameOf = useManagerNameOf();
  const listed = useTaskListRow(useTaskListCollections().agents, cardAgentId(card));
  const name = senderName(card, listed, agents, models, nameOf);
  const title = useFeedTitle(card);

  const drop = useDropTarget(
    (dropped) => {
      if (handDrop(card.key, handedOf(dropped))) onPick(card.key);
    },
    { takes: DROPPED_KINDS },
  );

  return (
    <CardMentions card={card} manager={listed}>
      <ListRow
        ink={LIST_ROW_INK.SIDEBAR}
        drop={{ over: drop.over, ...drop.target }}
        leading={
          <span className="inline-flex items-center gap-tight-gap">
            <UnreadMark unread={card.unread} />
            <span className="inline-flex size-manager-face-message items-center justify-center">
              <SenderFace
                card={card}
                listed={listed}
                name={name}
                models={models}
                readerId={readerId}
              />
            </span>
          </span>
        }
        title={
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.SECTION} truncate>
            {name}
          </Text>
        }
        description={
          title === undefined ? undefined : (
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} truncate>
              {title.drawn}
            </Text>
          )
        }
        foot={<Preview card={card} readerId={readerId} readImage={readImage} />}
        meta={
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.SOFT}>
            <Time at={card.activityAt} />
          </Text>
        }
        metaAt={LIST_ROW_META.TITLE}
        leadingAt={LIST_ROW_LEADING_AT.SIDE}
        current={current ? LIST_ROW_CURRENT.PAGE : undefined}
        currentLook={LIST_ROW_CURRENT_LOOK.FILL}
        unread={card.unread}
        placeKey={card.key}
        motion={{ ...ROW_MOTION, layoutDependency: order }}
        onPress={() => onPick(card.key)}
      />
    </CardMentions>
  );
}

interface MailProps extends InboxDeckHostProps {
  readonly whole: ReadonlyMap<string, InboxItem>;
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
  readonly head: ReactNode;
  readonly toFeed: (() => void) | undefined;
  readonly thread: InboxMailThread;
}

export function InboxMail(props: MailProps): React.JSX.Element {
  return (
    <Fragment key={props.tasks.workspace?.id}>
      <MailPanes {...props} />
    </Fragment>
  );
}

function MailPanes({
  groups,
  whole,
  tasks,
  agents,
  marks,
  reading,
  failed,
  onRetry,
  shown,
  head,
  onViewThread,
  toFeed,
  managerId,
  thread: routed,
}: MailProps): React.JSX.Element {
  const { frame, now, pending, cards, hadCards, doors, deck, setDeck, finishCard, holds, keyed } =
    useInboxDeckHost({
      groups,
      tasks,
      agents,
      marks,
      shown,
      onViewThread,
      managerId,
    });

  const list = useRef<HTMLDivElement | null>(null);
  const readerId = tasks.me;
  const [width, setWidth] = useState<number | undefined>(undefined);
  const [opened, setOpened] = useState(routed.thread !== undefined || routed.itemId !== undefined);

  const [itemShown, setItemShown] = useState(routed.itemId);

  if (routed.itemId !== itemShown) {
    setItemShown(routed.itemId);

    if (routed.itemId !== undefined) setOpened(true);
  }

  const split = useSideSplit({
    at: SIDE_SPLIT_AT.START,
    open: true,
    width,
    bounds: LIST_BOUNDS,
    mainMin: DETAIL_MIN,
    label: MAIL_WORDS.RESIZE,
    onResize: setWidth,
  });

  const readInboxImage = agents.readInboxImage;

  const readImage = useCallback<PictureReader>(
    (itemId, attachmentId) => readInboxImage({ itemId, attachmentId }),
    [readInboxImage],
  );

  const view = deckView(deck, cards, DECK_START, now);

  if (view.deck !== deck) setDeck(view.deck);

  const itemKey = routed.itemId === undefined ? undefined : entryHolding(cards, routed.itemId)?.key;

  const pickedKey = routed.thread ?? itemKey;
  const pick: MailPick = pickedKey === undefined ? MAIL_START : { key: pickedKey };
  const listed = mailListed(cards, view);
  const [hold, setHold] = useState<MailHold | undefined>(undefined);
  const nextHold = mailHoldOf(hold, listed, cards, pick);

  if (nextHold !== hold) setHold(nextHold);

  const remaining = mailHeld(
    listed,
    cards,
    nextHold,
    (card) => card.key !== itemKey && cardPutOff(card, now),
  );

  const picked = mailPicked(remaining, pick);

  const { current, at } = picked;
  const currentKey = current?.key;
  const shownKey = useRef<string>(undefined);

  useEffect(() => {
    if (currentKey !== undefined) {
      shownKey.current = currentKey;

      return;
    }

    if (routed.thread === undefined || shownKey.current !== routed.thread) return;
    shownKey.current = undefined;
    routed.onThread(undefined, true);
  }, [currentKey, routed]);
  const listShown = !(split.alone && opened && current !== undefined);
  useReadWhileShown(current, shown && (!split.alone || opened), doors.acts);

  useLayoutEffect(() => {
    if (currentKey === undefined || !listShown) return;
    const scroller = list.current;
    const row = rowOf(scroller, currentKey);

    if (scroller === null || row === undefined) return;
    revealWithin(scroller, row);
    const focused = document.activeElement;
    const lost = focused === null || focused === document.body;

    const astray =
      focused instanceof HTMLElement && scroller.contains(focused) && !row.contains(focused);

    if (lost || astray) row.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [currentKey, listShown]);

  const show = (next: MailPick | undefined, replace: boolean) => {
    if (next !== undefined && next.key !== pick.key) routed.onThread(next.key, replace);
  };

  const stepBy = (by: MailStep) => show(mailStep(remaining, pick, by), false);

  const pickKey = (key: string) => show(mailPickOf(remaining, key), false);

  const openKey = (key: string) => {
    show(mailPickOf(remaining, key), false);
    setOpened(true);
  };

  const moveOff = () =>
    show(
      mailStep(remaining, pick, MAIL_STEP.NEXT) ??
        mailStep(remaining, pick, MAIL_STEP.PREVIOUS) ??
        MAIL_START,
      true,
    );

  const asking = current !== undefined && deckCardAsk(current) !== undefined;

  const dismissAsk =
    current === undefined || !asking
      ? undefined
      : () => {
          moveOff();
          finishCard(current, dismissedWords);
        };

  const toggleRead = current === undefined ? undefined : () => toggleEntryRead(current, doors.acts);

  const laterDoors = { itemLaters: useItemLaters(), messageLaters: useMessageLaters() };
  const currentLater = current === undefined ? undefined : deckCardLater(current, laterDoors);

  const putLater =
    current === undefined || currentLater === undefined
      ? undefined
      : () => {
          moveOff();
          laterDeckCard(current, currentLater, setDeck);
        };

  const stepTo = (by: MailStep) =>
    mailStep(remaining, pick, by) === undefined ? undefined : () => stepBy(by);

  const previous = stepTo(MAIL_STEP.PREVIOUS);
  const next = stepTo(MAIL_STEP.NEXT);

  useAppCommand(APP_COMMAND.NEXT_INBOX_ITEM, keyed(next), holds);

  useAppCommand(APP_COMMAND.PREVIOUS_INBOX_ITEM, keyed(previous), holds);

  useAppCommand(APP_COMMAND.RESOLVE, keyed(dismissAsk), holds);
  useAppCommand(APP_COMMAND.TOGGLE_READ, keyed(toggleRead), holds);
  useAppCommand(APP_COMMAND.REMIND_ME, keyed(putLater), holds);

  if (remaining.length === 0) {
    return (
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {head}
        {failed ? (
          <EmptyState
            icon={<GLYPH.FAILED />}
            title={MAIL_WORDS.FAILED_TITLE}
            alert
            action={{ label: MAIL_WORDS.RETRY, icon: <GLYPH.RETRY />, onClick: onRetry }}
          />
        ) : null}
        {reading || pending || failed ? null : (
          <InboxZero view={INBOX_ZERO_VIEW.MAIL} hadCards={hadCards} toFeed={toFeed} />
        )}
      </div>
    );
  }

  const order = remaining.map((card) => card.key).join(" ");

  const listPane = (
    <NewAboveFrame
      scroller={list}
      newAbove={{ keys: remaining.map((card) => card.key), narrowing: undefined }}
    >
      <ScrollArea ref={list}>
        <div className="p-row-inset">
          <ReplayPrivate>
            <LazyMotion features={loadDomMax}>
              <MotionConfig reducedMotion="user" transition={ROW_GLIDE}>
                <List
                  label={MAIL_WORDS.LIST}
                  inset={LIST_INSET.ROW}
                  onStepTo={pickKey}
                  rovingStop={ROVING_STOP.CHOSEN}
                >
                  <AnimatePresence initial={false} mode="popLayout">
                    {remaining.map((card) => (
                      <ThreadRow
                        key={card.key}
                        card={card}
                        order={order}
                        current={card.key === currentKey}
                        agents={agents.agents}
                        models={agents.models}
                        readerId={readerId}
                        readImage={readImage}
                        onPick={openKey}
                      />
                    ))}
                  </AnimatePresence>
                </List>
              </MotionConfig>
            </LazyMotion>
          </ReplayPrivate>
        </div>
      </ScrollArea>
    </NewAboveFrame>
  );

  const detailPane =
    current === undefined ? (
      <EmptyState icon={<GLYPH.INBOX />} title={MAIL_WORDS.NONE_OPEN} />
    ) : (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="@container/mail-bar flex-none border-b border-border">
          <div className="flex min-w-0 items-center justify-between gap-control-gap px-row-inset py-tight-gap @max-[440px]/mail-bar:[--ui-fold:folded]">
            <span className="inline-flex min-w-0 items-center gap-ui-2">
              {split.alone ? (
                <BackButton
                  look={BACK_BUTTON_LOOK.GLYPH}
                  label={MAIL_WORDS.BACK}
                  place={MAIL_WORDS.BACK_PLACE}
                  onBack={() => setOpened(false)}
                  keys={commandKeys(APP_COMMAND.BACK)}
                />
              ) : null}
              <FoldingButton
                label={current.unread ? MAIL_WORDS.MARK_READ : MAIL_WORDS.MARK_UNREAD}
                icon={current.unread ? <MailOpenIcon /> : <MailIcon />}
                size={BUTTON_SIZE.COMPACT}
                hint={current.unread ? MarkReadHint : MarkUnreadHint}
                onClick={toggleRead}
              />
              <FoldingButton
                label={MAIL_WORDS.LATER}
                icon={<GLYPH.TIME />}
                size={BUTTON_SIZE.COMPACT}
                hint={LaterHint}
                disabled={putLater === undefined}
                onClick={putLater}
              />
            </span>
            <Pager
              axis={PAGER_AXIS.HORIZONTAL}
              place={{ at: at + 1, total: remaining.length }}
              previous={{
                label: MAIL_WORDS.PREVIOUS,
                keys: commandKeys(APP_COMMAND.PREVIOUS_INBOX_ITEM),
                onStep: previous,
              }}
              next={{
                label: MAIL_WORDS.NEXT,
                keys: commandKeys(APP_COMMAND.NEXT_INBOX_ITEM),
                onStep: next,
              }}
            />
          </div>
        </div>

        <ScrollArea key={current.key}>
          <div className="mx-auto flex w-full max-w-page-measure flex-col px-list-inset pt-section-gap pb-list-inset">
            <ReplayPrivate>
              <FeedCardLookContext value={FEED_CARD_LOOK.MAIL}>
                <MailThreadCornerContext
                  value={
                    dismissAsk === undefined ? null : (
                      <Tooltip label={MAIL_WORDS.DISMISS} keys={commandKeys(APP_COMMAND.RESOLVE)}>
                        <Button
                          variant={BUTTON_VARIANT.QUIET}
                          size={BUTTON_SIZE.COMPACT}
                          onClick={dismissAsk}
                        >
                          {MAIL_WORDS.DISMISS}
                        </Button>
                      </Tooltip>
                    )
                  }
                >
                  <InboxFocusCard card={current} whole={whole} doors={doors} />
                </MailThreadCornerContext>
              </FeedCardLookContext>
            </ReplayPrivate>
          </div>
        </ScrollArea>
      </div>
    );

  return (
    <div ref={frame} className="flex min-h-0 flex-1 flex-col">
      {head}
      <SideSplit
        split={split}
        side={listShown ? listPane : detailPane}
        main={split.alone ? null : detailPane}
      />
    </div>
  );
}
