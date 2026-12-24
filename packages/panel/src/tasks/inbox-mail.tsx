import type { AgentSummary, ListedAgent } from "@repo/features/agent-wire";
import type { FileChip } from "@repo/features/attachment-model";
import { isVideoType } from "@repo/features/conversation-picture-wire";
import { filesMarked } from "@repo/features/file-marker";
import { cardPutOff, DECK_START, deckView } from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { FEED_ENTRY, type FeedManagerThread } from "@repo/features/inbox-feed-model";
import {
  holderName,
  INBOX_RUN_LABEL,
  INBOX_RUNS,
  type InboxAnyHolder,
  type InboxRun,
  inboxLatestMarkdown,
  inboxPreviewMarkdown,
} from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { ManagerThreadMessage } from "@repo/features/manager-threads-live";
import type { MessageFileChip } from "@repo/features/message-files";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { TERM } from "@repo/features/words";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  EmptyState,
  GROUP_HEAD,
  GROUP_HEADING,
  GROUP_LOOK,
  GroupHeader,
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
  NAV_COUNT_SHOWN,
  NewAboveFrame,
  OneLine,
  QuietWords,
  ROVING_STOP,
  ScrollArea,
  SIDE_SPLIT_AT,
  SideSplit,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Time,
  UnreadMark,
  useDropTarget,
  useNearView,
  useRovingKeys,
  useSideSplit,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { PICTURE_STATE, pictureStateOf } from "@repo/ui/picture-read";
import { ReplayMask, ReplayPrivate, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useQueries } from "@tanstack/react-query";
import { Schema } from "effect";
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
import { groupCount } from "../desktop/sidebar-fold.js";
import type { InboxMailThread } from "../inbox-route.js";
import { type PictureReader, pictureQuery } from "../picture-query.js";
import { revealWithin } from "../scroll-within.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { keptKey } from "../use-kept.js";
import { useDeviceFold } from "../view-choices.js";
import { agentName } from "./agent-model.js";
import { lineSubject } from "./agent-ref.js";
import { chatFileChips } from "./chat-file-chips.js";
import { AgentFace } from "./feed-message.js";
import { DROPPED_KINDS, handDrop, handedOf } from "./handed-drops.js";
import { InboxFocusCard, useReadWhileShown } from "./inbox-feed.js";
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
  mailRuns,
  mailStep,
} from "./inbox-mail-model.js";
import { INBOX_ZERO_VIEW, InboxZero } from "./inbox-zero.js";
import { clippedLineFiles, SentMessageWords } from "./skill-chip.js";
import { useFeedTitle } from "./stored-title.js";
import { AgentPlaceMentions, HolderPlaceMentions } from "./task-mentions.js";
import type { AgentsControl } from "./use-agents.js";
import {
  type InboxDeckCard,
  type InboxDeckHostProps,
  recentFirst,
  useInboxDeckHost,
} from "./use-inbox-deck-host.js";

const MAIL_WORDS = {
  LIST: "Inbox threads",
  RESIZE: "Resize the thread list",
  BACK: "Threads",
  BACK_PLACE: "the thread list",
  DONE: "Done",
  OF: "of",
  FAILED_TITLE: "Couldn't load your Inbox",
  NONE_OPEN: "Choose a thread",
  RETRY: "Try again",
} as const;

const LIST_BOUNDS = { MIN: 240, MAX: 520, DEFAULT: 340 } as const;

const DETAIL_MIN = 360;

const ROW_SELECTOR = "[data-place-key]";

const NO_RUNS: readonly InboxRun[] = [];

const KEPT_RUN_FOLDS = keptKey(
  "app.inboxFoldedRuns",
  Schema.fromJsonString(Schema.Array(Schema.Literals(INBOX_RUNS))),
);

interface RunFolds {
  readonly folded: readonly InboxRun[];
  readonly onFold: (run: InboxRun, fold: boolean) => void;
}

function useRunFolds(): RunFolds {
  const staged = useAppStateSlice(selectFixtureStaged) === true;
  const folds = useDeviceFold(VIEW_CHOICE_KEY.INBOX_FOLDED_RUNS, KEPT_RUN_FOLDS, NO_RUNS, staged);

  const onFold = (run: InboxRun, fold: boolean) =>
    folds.change((held) => [...held.filter((each) => each !== run), ...(fold ? [run] : [])]);

  return { folded: folds.value, onFold };
}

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
): string {
  if (card.kind === FEED_ENTRY.MANAGER_THREAD) {
    return card.thread.managerTitle ?? card.thread.root.authorName;
  }

  if (listed !== undefined) return agentName(listed, models);

  return agents?.find((each) => each.id === card.item.agentId)?.title ?? holderName(card.holder);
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
  const known = listed?.face;
  const face = card.kind === FEED_ENTRY.MANAGER_THREAD ? (card.thread.managerFace ?? known) : known;
  const subject = listed === undefined ? undefined : lineSubject(listed, models, readerId);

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
  const { words, files } = markdown(item, nameOf);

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
    <SentMessageWords agentId={item.agentId} files={chips} words={words} clip={PREVIEW_CHARS} />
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
  const writer = mailChatWriter(message, readerId);

  const said = filesMarked(
    message.text.trim(),
    files.map((file) => file.name),
  );

  const words = writer === undefined ? said : `${writer}: ${said}`;

  return (
    <SentMessageWords agentId={message.agentId} files={files} words={words} clip={PREVIEW_CHARS} />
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
  current,
  agents,
  models,
  readerId,
  readImage,
  onPick,
}: {
  card: InboxDeckCard;
  current: boolean;
  agents: readonly AgentSummary[] | undefined;
  models: AgentsControl["models"];
  readerId: string | undefined;
  readImage: PictureReader;
  onPick: (key: string) => void;
}): React.JSX.Element {
  const listed = useTaskListRow(useTaskListCollections().agents, cardAgentId(card));
  const name = senderName(card, listed, agents, models);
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
    useInboxDeckHost({ groups, tasks, agents, marks, shown, onViewThread, managerId });

  const list = useRef<HTMLDivElement | null>(null);
  const readerId = tasks.me;
  const [width, setWidth] = useState<number | undefined>(undefined);
  const [opened, setOpened] = useState(routed.thread !== undefined);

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

  const pick: MailPick = routed.thread === undefined ? MAIL_START : { key: routed.thread };
  const listed = mailListed(recentFirst(view.remaining), pick.key);
  const [hold, setHold] = useState<MailHold | undefined>(undefined);
  const nextHold = mailHoldOf(hold, listed, cards, pick);

  if (nextHold !== hold) setHold(nextHold);

  const folds = useRunFolds();

  const runsWalk = useRovingKeys<HTMLDivElement>({
    stop: ROVING_STOP.CHOSEN,
    moveTo: (item) => {
      item.focus();
      const key = item.closest<HTMLElement>(ROW_SELECTOR)?.dataset["placeKey"];

      if (key !== undefined) pickKey(key);
    },
  });

  const { runs, shown: remaining } = mailRuns(
    mailHeld(listed, cards, nextHold, (card) => cardPutOff(card, now)),
    folds.folded,
    pick.key,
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
    if (next !== undefined) routed.onThread(next.key, replace);
  };

  const stepBy = (by: MailStep) => show(mailStep(remaining, pick, by), false);

  const pickKey = (key: string) => show(mailPickOf(remaining, key), false);

  const openKey = (key: string) => {
    show(mailPickOf(remaining, key), false);
    setOpened(true);
  };

  const finish =
    current === undefined
      ? undefined
      : () => {
          show(
            mailStep(remaining, pick, MAIL_STEP.NEXT) ??
              mailStep(remaining, pick, MAIL_STEP.PREVIOUS) ??
              MAIL_START,
            true,
          );
          finishCard(current);
        };

  const canStep = (by: MailStep) => mailStep(remaining, pick, by) !== undefined;

  useAppCommand(
    APP_COMMAND.NEXT_INBOX_ITEM,
    keyed(canStep(MAIL_STEP.NEXT) ? () => stepBy(MAIL_STEP.NEXT) : undefined),
    holds,
  );

  useAppCommand(
    APP_COMMAND.PREVIOUS_INBOX_ITEM,
    keyed(canStep(MAIL_STEP.PREVIOUS) ? () => stepBy(MAIL_STEP.PREVIOUS) : undefined),
    holds,
  );

  useAppCommand(APP_COMMAND.RESOLVE, keyed(finish), holds);

  if (runs === undefined && remaining.length === 0) {
    return (
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {head}
        {failed ? (
          <EmptyState
            icon={<GLYPH.FAILED />}
            title={MAIL_WORDS.FAILED_TITLE}
            replayUnmasked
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

  const threadList = (shownCards: readonly InboxDeckCard[], joinsWalk: boolean) => (
    <List
      label={MAIL_WORDS.LIST}
      inset={LIST_INSET.ROW}
      onStepTo={pickKey}
      rovingStop={ROVING_STOP.CHOSEN}
      joinsWalk={joinsWalk}
    >
      {shownCards.map((card) => (
        <ThreadRow
          key={card.key}
          card={card}
          current={card.key === currentKey}
          agents={agents.agents}
          models={agents.models}
          readerId={readerId}
          readImage={readImage}
          onPick={openKey}
        />
      ))}
    </List>
  );

  const listPane = (
    <NewAboveFrame
      scroller={list}
      newAbove={{ keys: remaining.map((card) => card.key), narrowing: undefined }}
    >
      <ScrollArea ref={list}>
        <div className="p-row-inset">
          <ReplayMask>
            {runs === undefined ? (
              threadList(remaining, false)
            ) : (
              <div {...runsWalk}>
                {runs.map(({ run, cards: inRun, count, folded }) => (
                  <GroupHeader
                    key={run}
                    look={GROUP_LOOK.SECTION}
                    heading={GROUP_HEADING.NONE}
                    head={GROUP_HEAD.STICKS}
                    label={INBOX_RUN_LABEL[run]}
                    count={{ ...groupCount(count, TERM.INBOX_ITEM), shown: NAV_COUNT_SHOWN.ALWAYS }}
                    fold={{ open: !folded, onOpenChange: (open) => folds.onFold(run, !open) }}
                  >
                    {inRun.length === 0 ? null : threadList(inRun, true)}
                  </GroupHeader>
                ))}
              </div>
            )}
          </ReplayMask>
        </div>
      </ScrollArea>
    </NewAboveFrame>
  );

  const detailPane =
    current === undefined ? (
      <EmptyState icon={<GLYPH.INBOX />} title={MAIL_WORDS.NONE_OPEN} replayUnmasked />
    ) : (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <ReplayUnmask>
          <div className="flex min-w-0 items-center justify-between gap-control-gap border-b border-border px-list-inset py-tight-gap">
            <span className="inline-flex min-w-0 items-center gap-tight-gap">
              {split.alone ? (
                <BackButton
                  look={BACK_BUTTON_LOOK.GLYPH}
                  label={MAIL_WORDS.BACK}
                  place={MAIL_WORDS.BACK_PLACE}
                  onBack={() => setOpened(false)}
                />
              ) : null}
              <QuietWords>{`${String(at + 1)} ${MAIL_WORDS.OF} ${String(remaining.length)}`}</QuietWords>
            </span>
            <Button
              size={BUTTON_SIZE.COMPACT}
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<GLYPH.DONE />}
              onClick={finish}
            >
              {MAIL_WORDS.DONE}
            </Button>
          </div>
        </ReplayUnmask>
        <ScrollArea key={current.key}>
          <div className="mx-auto flex w-full max-w-page-measure flex-col px-list-inset pt-section-gap pb-list-inset">
            <ReplayMask>
              <InboxFocusCard card={current} whole={whole} doors={doors} />
            </ReplayMask>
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
