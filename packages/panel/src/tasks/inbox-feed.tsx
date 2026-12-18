import { RETRY_LINE } from "@repo/features/agent-end-line";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND, type Entity } from "@repo/features/entity-kind";
import type { DeckCard } from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT, type InboxDraft } from "@repo/features/inbox-draft";
import {
  FEED_ENTRY,
  FEED_NEED_WORDS,
  FEED_NOTHING_LAID,
  FEED_SECTION,
  FEED_SECTIONS_OPEN_AT_FIRST,
  FEED_SETTLE,
  type FeedAgentFailed,
  type FeedEntry,
  type FeedFresh,
  type FeedLaid,
  type FeedLaidOut,
  type FeedLimitReached,
  type FeedManagerThread,
  type FeedOrder,
  type FeedSection,
  type FeedSectionsOpen,
  type FeedSettle,
  type FeedTaskThread,
  feedEntryHandled,
  feedEntryMark,
  feedEntryRead,
  feedEntryTitle,
  feedFresh,
  feedLay,
  feedOrder,
  feedReminderMark,
  INBOX_FEED_WORDS,
  inboxFeedEntries,
  limitGroupedEntries,
} from "@repo/features/inbox-feed-model";
import {
  holderName,
  holderRepository,
  holderTask,
  holderWorkspaceId,
  INBOX_EARLIER_WORDS,
  INBOX_FEED_EMPTY,
  INBOX_NOT_READ,
  type InboxAnyHolder,
  type InboxGroup,
  isUnread,
  SETTLED_SAID,
  type SettledSaid,
} from "@repo/features/inbox-list-model";
import { inboxSetAsideAsks } from "@repo/features/inbox-settled-asks";
import type { UndeliveredReply } from "@repo/features/inbox-undelivered";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
  openAskOf,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  CHAT_ASK_QUIET,
  CHAT_THREAD_LINE,
  type ChatAskQuiet,
  type ChatAskResolve,
  type ChatLineAnswer,
  type ChatThreadAsk,
  chatAskMessage,
  chatAskOf,
  chatAsksByMessage,
  chatLineAnswer,
  chatLineSettled,
  chatThreadAsk,
  feedThreadLines,
} from "@repo/features/manager-chat-ask";
import {
  isChatPinned,
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
} from "@repo/features/manager-chat-live";
import {
  cardThreadOf,
  threadMessagesOf,
  withThreadReplies,
} from "@repo/features/manager-chat-thread-read";
import {
  CHAT_PINS_TAB_WORDS,
  type ChatRunMark,
  type ChatSendingMark,
  chatRunOpens,
  chatSendingPlaces,
  inboxRunMark,
} from "@repo/features/manager-chat-view";
import {
  type ManagerThreadMessage,
  type ManagerThreadView,
  threadClientKeys,
} from "@repo/features/manager-threads-live";
import {
  cardNewFrom,
  cardNewLineOf,
  landedBelowWrote,
  type NewLine,
  type NewLineHolds,
  type NewLineMessage,
  type NewLineThread,
  newLineAt,
  newLineBelowWrote,
  newLineHolds,
  splittingReadThrough,
  threadWroteThrough,
  wroteThroughOf,
} from "@repo/features/new-line-model";
import { OLDER_READ, olderAskedHere } from "@repo/features/older-reads";
import { READ_MARK, type ReadMark } from "@repo/features/read-mark";
import { setupThreadCard } from "@repo/features/setup-card-model";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { type ShownHolds, type ShownReply, shownHolds } from "@repo/features/shown-replies-model";
import { SURFACE_KIND } from "@repo/features/surface-open";
import { usageLimitTitle } from "@repo/features/usage-limit-words";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { writeViaOf } from "@repo/features/write-via";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING } from "@repo/host/held-read";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  BUTTON_SIZE,
  ChannelMessage,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FeedCard,
  type FeedCardFold,
  FeedCardSkeleton,
  type FeedCardStanding,
  GROUP_LOOK,
  GroupHeader,
  GroupSectionBody,
  HarnessMark,
  IconButton,
  KEPT_SCROLL,
  type KeptPlace,
  NEW_ITEMS_TOWARD,
  NewItemsPill,
  NewMessagesRule,
  newMessagesStandingOf,
  PlaceholderScope,
  QuietWords,
  SCROLL_ANCHOR,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
  STATUS_TONE,
  StandingMark,
  Tooltip,
  useChangedAround,
  useMinute,
  useNearView,
  useNewAbove,
  usePlaceKept,
  withinReach,
} from "@repo/ui";
import {
  Conversation,
  ConversationContent,
  ConversationLanding,
  ConversationScrollButton,
} from "@repo/ui/conversation";
import { GLYPH } from "@repo/ui/icons";
import { LANDED_FAILURE, LazyBoundary } from "@repo/ui/lazy-boundary";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import {
  type InboxThreadStripTab,
  inboxThreadTab,
  STRIP_TAB_KIND,
  TAB_WORDS,
  type ThreadStripTab,
} from "@repo/ui/tab-strip-model";
import {
  useVirtualRuns,
  VIRTUAL_ROW_KEY_ATTRIBUTE,
  type VirtualRowMeasurements,
  VirtualRows,
  type VirtualRowsHandle,
  type VirtualRuns,
} from "@repo/ui/virtual-rows";
import { useMutation } from "@tanstack/react-query";
import { Store, useSelector } from "@tanstack/react-store";
import { absurd } from "effect";
import {
  createContext,
  Fragment,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type ActResult, type Unreached, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import {
  MANAGER_THREAD_BOX,
  MANAGER_THREAD_TAB,
  managerChatLoaded,
} from "../desktop/pages-on-demand.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { useFindOpen } from "../find-in-tab.js";
import { chatSlackAuthor } from "../member-directory.js";
import { useMutationCalls } from "../mutation-calls.js";
import { centerWithin, scrollerOf, topWithin } from "../scroll-within.js";
import {
  useFailedAgents,
  useNamedTask,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { showToast } from "../toast.js";
import { toastChip } from "../toast-chip.js";
import { pressTakeBack, type TakeBackWrite } from "../undo-stack.js";
import { useWindowLooked } from "../use-page-visible.js";
import { type FindRow, type FindRowsHandle, useVirtualFind } from "../virtual-find.js";
import { TryAgainPress } from "./agent-end-row.js";
import { agentName, providerOf } from "./agent-model.js";
import { AgentPicturesProvider, useAgentPictureDoor } from "./agent-pictures.js";
import { type AgentSubject, lineSubject } from "./agent-ref.js";
import { AgentTabFoot, AgentTabFrame } from "./agent-tab-frame.js";
import { ManagerThreadTabSkeleton } from "./agent-tab-skeleton.js";
import { type ChatMarks, useMessageActions } from "./chat-message-actions.js";
import { useChatRowActions } from "./chat-row-actions.js";
import { PaneDropOverlay, PaneTakers, usePaneDrop } from "./drop-pane.js";
import { EarlierFold } from "./earlier-fold.js";
import {
  AskResolvedMessage,
  ChatThreadMessage,
  FEED_WRITER,
  FeedMessage,
  FeedQuietMessage,
  type FeedWriter,
  HeldItemMessage,
  type ItemMarking,
  type ItemWriter,
  PooledAskAnswer,
  PooledAskResolved,
} from "./feed-message.js";
import {
  type FeedViewReads,
  FeedViewReadsProvider,
  useFeedViewReads,
  useViewedCard,
} from "./feed-view-reads.js";
import { useHandedDrops } from "./handed-drops.js";
import {
  type HeldReply,
  HeldReplyMessage,
  type MessageAuthor,
  useReaderAuthor,
} from "./held-reply.js";
import { answerKeywords } from "./inbox-answer-box.js";
import { HeldControls, OptionKeysContext } from "./inbox-ask-controls.js";
import { type InboxResolver, useInboxResolver } from "./inbox-close.js";
import { useInboxFeedAsked } from "./inbox-feed-asked.js";
import { InboxEmpty } from "./inbox-list.js";
import { InboxPictures } from "./inbox-pictures.js";
import { type ItemInboxes, itemInboxes } from "./item-inboxes.js";
import { sameFields, useKept as useKeptWhile } from "./kept-draws.js";
import { KeysSheet, type SheetGroup } from "./keys-sheet.js";
import { LimitMove } from "./limit-move.js";
import {
  AsksInThreadProvider,
  ChatMessageAsk,
  ItemReplyBox,
  type ManagerAsks,
  ManagerAsksProvider,
  useMessageResolve,
  withThreadAsks,
} from "./manager-chat-ask.js";
import { type ChatEdit, useChatEdit } from "./manager-chat-edit.js";
import { type ChatPin, useChatPin } from "./manager-chat-pins.js";
import { type ChatReact, ChatReactions, useChatReact } from "./manager-chat-reactions.js";
import { useManagerChatReads } from "./manager-chat-reads.js";
import type { ThreadOpening } from "./manager-chat-tab.js";
import { threadDeleteOffer, useChatThreadDelete } from "./manager-chat-thread-delete.js";
import { ChatSlackMark, THREAD_WORDS, useThreadDoors } from "./manager-chat-threads.js";
import { useManagerFeedGroups } from "./manager-inbox-count.js";
import {
  chatLaterSubject,
  type DueLaterClear,
  itemLaterSubject,
  type LaterOwns,
  type MessageLater,
  useDueLaterClear,
  useMessageLaters,
} from "./message-later.js";
import {
  messageElement,
  THREAD_MESSAGE_GONE,
  useItemMessageAsked,
  useMessageReveal,
} from "./message-links.js";
import { PlaceMark } from "./place-mark.js";
import { PlaceSkillFiles } from "./place-skill-files.js";
import { usePlaceSkills } from "./repository-skills.js";
import { SetupAskCard } from "./setup-card.js";
import type { SkillSource } from "./skill-picker.js";
import { useFeedTitle } from "./stored-title.js";
import {
  AgentPlaceMentions,
  HolderPlaceMentions,
  SharedMentionsProvider,
  type SharedOpenFile,
} from "./task-mentions.js";
import { ThreadFromMessage } from "./thread-from-message.js";
import { useMessagesOpenSpan } from "./thread-rows.js";
import type { AgentsControl } from "./use-agents.js";
import { useFeedThreads } from "./use-feed-threads.js";
import { useKeptThread } from "./use-inbox-items.js";
import { useInboxOlderPages } from "./use-inbox-older-pages.js";
import { type InboxOpenSlot, inboxOpenSlot, useInboxOpenSpan } from "./use-inbox-open-span.js";
import { type InboxReadMarks, useInboxReadMarks, useReadOnOpen } from "./use-inbox-read-marks.js";
import { useItemThread } from "./use-item-thread.js";
import {
  type HeldTaskInboxControl,
  type InboxImageReads,
  type PendingInboxReply,
  type TaskInboxControl,
  useTaskInbox,
} from "./use-task-inbox.js";
import type { TasksControl } from "./use-tasks-tab.js";
import type { ThreadOlder } from "./use-thread-older.js";

const INBOX_FEED_SURFACES = [SURFACE_KIND.THREADS, SURFACE_KIND.INBOX] as const;

const FEED_WORDS = {
  ...INBOX_FEED_WORDS,
  READING: loadingWords("your inbox"),
  MARK_REFUSED: "Couldn't mark the thread. Try again.",
  DONE_REFUSED: "Couldn't mark the thread done. Try again.",
  UNDONE_REFUSED: "Couldn't reopen the thread. Try again.",
  OLDER_NOT_READ: readFailedWords("your earlier Manager threads"),
  HANDLED_NOT_READ: readFailedWords("your earlier handled items"),
  EARLIER_MESSAGES: INBOX_EARLIER_WORDS.EARLIER_MESSAGES,
  READING_EARLIER: INBOX_EARLIER_WORDS.READING_EARLIER,
  EARLIER_NOT_READ: INBOX_EARLIER_WORDS.EARLIER_NOT_READ,
} as const;

const READER_SCROLLS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

export const FEED_CARD_ESTIMATE_PX = 400;

const FEED_ROW_ESTIMATE_PX = 40;

export const FEED_CARD_GAP_PX = 12;

const NO_MESSAGES: readonly InboxMessage[] = [];

const ALL_SECTIONS_OPEN: FeedSectionsOpen = {
  [FEED_SECTION.NEEDS_YOU]: true,
  [FEED_SECTION.NEW]: true,
  [FEED_SECTION.EARLIER]: true,
  [FEED_SECTION.HANDLED]: true,
};

const NO_FIND_ROWS: readonly FindRow[] = [];

const NO_ASK_EVENTS: Pick<ChatThreadAsk<InboxItem>, "resolves" | "quiet"> = {
  resolves: [],
  quiet: [],
};

const FEED_SKELETON_CARDS = [
  { place: "120px", messages: [["92%", "64%"], ["48%"]] },
  { place: "96px", messages: [["72%"]] },
  { place: "140px", messages: [["88%", "40%"], ["56%"]] },
] as const;

const SKELETON_NAME = "112px";
const SKELETON_TIME = "40px";

export interface FeedActs {
  readonly marks: InboxReadMarks;
  readonly markAgent: (
    input: {
      readonly agentId: string;
      readonly readMark: ReadMark;
      readonly unreadFrom?: { readonly messageId: string; readonly sentAt: number };
      readonly thread?: string;
    },
    onRefused?: () => void,
  ) => void;
  readonly doneThread: (press: ThreadDonePress) => void;
}

interface ThreadDonePress {
  readonly agentId: string;
  readonly thread: string;
  readonly title: string;
}

type DoneThreadAnswer =
  | ActResult<typeof ACT_KIND.AGENTS_DONE_THREAD>
  | Unreached<typeof AGENT_CALL_FAILURE.UNANSWERED>;

const doneUnreached = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

const doneAnswers = new WeakMap<ThreadDonePress, Promise<DoneThreadAnswer>>();

interface DoneThreadDoors {
  readonly done: (input: {
    readonly agentId: string;
    readonly thread: string;
    readonly done: boolean;
  }) => Promise<ActResult<typeof ACT_KIND.AGENTS_DONE_THREAD>>;
}

function doneRefusal(words: string, answer: DoneThreadAnswer) {
  return "failure" in answer
    ? { words, failure: { surface: FAILURE_SURFACE.ACT, cause: answer } }
    : undefined;
}

const DONE_WRITE = {
  words: () => FEED_WORDS.MARKED_DONE,
  chip: ({ title }) => toastChip(ENTITY_KIND.INBOX_ITEM, title),
  unmasked: () => true,
  act: ({ done }, press) => {
    const answered = done({ agentId: press.agentId, thread: press.thread, done: true }).catch(
      doneUnreached,
    );

    doneAnswers.set(press, answered);

    return answered;
  },
  undo: ({ done }, press) =>
    (doneAnswers.get(press) ?? Promise.resolve(undefined)).then((answer) =>
      answer !== undefined && "failure" in answer
        ? answer
        : done({ agentId: press.agentId, thread: press.thread, done: false }).catch(doneUnreached),
    ),
  refused: (_, answer) => {
    const refusal = doneRefusal(FEED_WORDS.DONE_REFUSED, answer);

    return refusal === undefined ? undefined : { ...refusal, whole: true };
  },
  unheld: (_, answer) => doneRefusal(FEED_WORDS.UNDONE_REFUSED, answer),
} satisfies TakeBackWrite<DoneThreadDoors, ThreadDonePress, DoneThreadAnswer, DoneThreadAnswer>;

type ThreadWriteAnswer = ActResult<typeof ACT_KIND.AGENTS_MARK_READ>;

function threadWriteRefused(words: string) {
  return (
    answer: ThreadWriteAnswer,
    asked: { readonly agentId: string; readonly thread?: string | undefined },
  ) => {
    if (asked.thread === undefined || !("failure" in answer)) return;

    showToast({
      replayUnmasked: true,
      words,
      tone: STATUS_TONE.DANGER,
      failure: { surface: FAILURE_SURFACE.ACT, cause: answer },
    });
  };
}

export function useFeedActs(marks: InboxReadMarks): FeedActs {
  const { mutateAsync: markAgent } = useMutation({
    ...actMutation(ACT_KIND.AGENTS_MARK_READ),
    onSuccess: threadWriteRefused(FEED_WORDS.MARK_REFUSED),
  });

  const { mutateAsync: done } = useMutationCalls(actMutation(ACT_KIND.AGENTS_DONE_THREAD));

  return useMemo(
    () => ({
      marks,
      markAgent: (input, onRefused) =>
        void markAgent(input).then(
          (answer) => {
            if ("failure" in answer) onRefused?.();
          },
          () => onRefused?.(),
        ),
      doneThread: (press) => void pressTakeBack(DONE_WRITE, { done }, press),
    }),
    [marks, markAgent, done],
  );
}

const READ_BY = {
  VIEW: "view",
  HAND: "hand",
} as const;

type ReadBy = (typeof READ_BY)[keyof typeof READ_BY];

type ItemDrafted = ((item: InboxRow) => boolean) | undefined;

function holdsDraft(draft: InboxDraft): boolean {
  return draft.note.trim() !== "" || draft.attachments.length > 0;
}

function readItems(
  items: readonly InboxRow[],
  by: ReadBy,
  acts: FeedActs,
  drafted: ItemDrafted,
): void {
  if (by === READ_BY.VIEW) {
    for (const item of items) if (isUnread(item)) void acts.marks.onOpenRead(item, false);

    return;
  }

  const keeps = (item: InboxRow) => (drafted === undefined ? !isUnread(item) : drafted(item));
  const settling = items.filter((item) => !keeps(item));

  if (settling.length > 0) acts.marks.onMarkEach(settling);

  for (const item of items) {
    if (keeps(item) && isUnread(item)) void acts.marks.onOpenRead(item, false);
  }
}

function readSeen(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  by: ReadBy,
  acts: FeedActs,
  drafted: ItemDrafted,
): void {
  const { mark, alsoAgentIds, items } = feedEntryRead(entry);

  for (const agentId of alsoAgentIds) acts.markAgent({ agentId, readMark: READ_MARK.READ });

  if (mark !== undefined) {
    acts.markAgent(
      mark.thread === undefined
        ? { agentId: mark.agentId, readMark: READ_MARK.READ }
        : { agentId: mark.agentId, readMark: READ_MARK.READ, thread: mark.thread },
    );
  }

  readItems(items, by, acts, drafted);
}

function dueOwner(entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>): LaterOwns {
  if (entry.kind === FEED_ENTRY.TASK_THREAD) return (on) => on.itemId === entry.item.id;

  if (entry.kind !== FEED_ENTRY.MANAGER_THREAD) return () => false;
  const { thread, asks } = entry;
  const asked = new Set(asks.map(({ item }) => item.id));

  return (on) =>
    (on.itemId !== null && asked.has(on.itemId)) ||
    (on.agentId === thread.agentId &&
      (on.chatId === thread.rootId || on.threadRoot === thread.rootId));
}

function removeDueOf(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  clearDue: DueLaterClear,
): (() => void) | undefined {
  return entry.due ? clearDue(dueOwner(entry)) : undefined;
}

function readViewed(entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>, acts: FeedActs): void {
  readSeen(entry, READ_BY.VIEW, acts, undefined);
}

export function useReadWhileShown(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent> | undefined,
  shown: boolean,
  acts: FeedActs,
): void {
  const looked = useWindowLooked();
  const readOn = useRef<{ readonly key: string; readonly activityAt: number }>(undefined);
  const looking = shown && looked ? entry : undefined;

  useEffect(() => {
    if (entry === undefined) readOn.current = undefined;

    if (looking === undefined) return;
    const held = readOn.current;

    if (held?.key === looking.key && held.activityAt === looking.activityAt) return;
    readOn.current = { key: looking.key, activityAt: looking.activityAt };

    if (looking.unread) readViewed(looking, acts);
  }, [entry, looking, acts]);
}

function readEntry(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  acts: FeedActs,
  drafted?: ItemDrafted,
): void {
  readSeen(entry, READ_BY.HAND, acts, drafted);
}

function ThreadOlderLine({ older }: { older: ThreadOlder }): ReactNode {
  const [place, { near }] = useNearView();
  const { load } = older;

  useEffect(() => {
    if (near) load?.();
  }, [near, load]);

  if (older.failed) {
    return (
      <div className="ps-channel-text">
        <ErrorState failure={unreadShown(FAILURE_SURFACE.INBOX_READ)} onRetry={older.retry}>
          {FEED_WORDS.EARLIER_NOT_READ}
        </ErrorState>
      </div>
    );
  }

  if (load === undefined) return null;

  return (
    <div ref={place} className="ps-channel-text text-caption text-muted-foreground">
      {older.loading ? FEED_WORDS.READING_EARLIER : FEED_WORDS.EARLIER_MESSAGES}
    </div>
  );
}

function NewRule({
  unread,
  lands = false,
}: {
  unread: boolean;
  lands?: boolean | undefined;
}): React.JSX.Element {
  const rule = <NewMessagesRule standing={newMessagesStandingOf(unread)} />;

  return lands ? <ConversationLanding>{rule}</ConversationLanding> : rule;
}

function othersItemMessage(message: InboxMessage, readerId: string | undefined): boolean {
  return message.author === INBOX_MESSAGE_AUTHOR.AGENT || message.member?.userId !== readerId;
}

function itemLineMessage(message: InboxMessage, readerId: string | undefined): NewLineMessage {
  return { id: message.id, at: message.createdAt, own: !othersItemMessage(message, readerId) };
}

function threadLineMessage(
  message: ManagerThreadMessage,
  readerId: string | undefined,
): NewLineMessage {
  return { id: message.id, at: message.createdAt, own: message.authorUserId === readerId };
}

function threadWroteAt(
  messages: readonly ManagerThreadMessage[],
  asks: ManagerAsks | undefined,
  readerId: string | undefined,
): number | undefined {
  return wroteThroughOf(
    messages.flatMap((message) => [
      threadLineMessage(message, readerId),
      ...(asks?.byMessage.get(message.id)?.thread ?? []).map((each) =>
        itemLineMessage(each, readerId),
      ),
    ]),
  );
}

const NewLinesContext = createContext<NewLineHolds | undefined>(undefined);

const ShownRepliesContext = createContext<ShownHolds | undefined>(undefined);

const EarlierOpenContext = createContext<Set<string> | undefined>(undefined);

export function HeldCardStates({ children }: { children: ReactNode }): React.JSX.Element {
  const [newLines] = useState(newLineHolds);
  const [earlierOpened] = useState(() => new Set<string>());

  return (
    <NewLinesContext.Provider value={newLines}>
      <EarlierOpenContext.Provider value={earlierOpened}>{children}</EarlierOpenContext.Provider>
    </NewLinesContext.Provider>
  );
}

function useEarlierOpen(itemId: string, allReplies: boolean): [boolean, () => void] {
  const opened = useContext(EarlierOpenContext);
  const [open, setOpen] = useState(() => allReplies || opened?.has(itemId) === true);

  const openUp = () => {
    opened?.add(itemId);
    setOpen(true);
  };

  return [open, openUp];
}

function useShownReplies<Reply extends ShownReply>(
  key: string,
  ready: boolean,
  replies: readonly Reply[],
  partial: boolean,
): readonly Reply[] {
  const feed = useContext(ShownRepliesContext);
  const [own] = useState(shownHolds);

  return (feed ?? own).shown(key, ready, replies, { count: replies.length, partial });
}

function useNewLine(key: string, ready: boolean, thread: NewLineThread) {
  const feed = useContext(NewLinesContext);
  const [own] = useState(newLineHolds);
  const holds = feed ?? own;
  const wrote = threadWroteThrough(thread);
  const line = holds.line(key, ready, cardNewLineOf(thread), wrote);
  const landed = landedBelowWrote(useFreshReplies(key)?.first, wrote);

  return {
    line,
    drawn: landed ?? line,
    belowWrote: (marked: NewLine) => newLineBelowWrote(marked, thread),
    move: (moved: NewLine) => holds.move(key, moved),
    holds,
  };
}

function useItemPlace(holder: InboxAnyHolder, tasks: TasksControl): string {
  const task = useNamedTask(holderTask(holder)?.id, tasks.typedNames);

  return task?.name ?? holderName(holder);
}

function holderEntity(holder: InboxAnyHolder, agentId: string): Entity {
  const task = holderTask(holder);

  return task === undefined
    ? { kind: ENTITY_KIND.AGENT, agentId }
    : { kind: ENTITY_KIND.PLAN, taskId: task.id };
}

function listedSubject(
  agent: ListedAgent,
  models: AgentsControl["models"],
  readerId: string | undefined,
): AgentSubject {
  return { ...lineSubject(agent, models, readerId), agent };
}

interface RunEntry {
  readonly key: string;
  readonly mark: ChatRunMark;
}

const RUN_BREAK = undefined;

function pendingSendingMark(
  reply: PendingInboxReply,
  readerId: string | undefined,
): ChatSendingMark {
  return {
    clientKey: reply.key,
    sentAt: reply.at,
    ...(readerId === undefined ? undefined : { sentBy: readerId }),
  };
}

function runEnd(drawn: readonly (RunEntry | undefined)[]): ChatRunMark | undefined {
  return drawn.at(-1)?.mark;
}

function continuingKeys(
  drawn: readonly (RunEntry | undefined)[],
  sending: readonly ChatSendingMark[] = [],
): ReadonlySet<string> {
  const opens = chatRunOpens(drawn.map((each) => each?.mark));
  const placed = chatSendingPlaces(runEnd(drawn), sending);

  return new Set([
    ...drawn.flatMap((each, at) => (each === undefined || opens[at] !== false ? [] : [each.key])),
    ...[...placed].flatMap(([key, place]) => (place.opens ? [] : [key])),
  ]);
}

const ITEM_LINE = {
  HELD: "held",
  SENDING: "sending",
  UNDELIVERED: "undelivered",
} as const;

type ItemLine =
  | { readonly kind: typeof ITEM_LINE.HELD; readonly message: InboxMessage }
  | { readonly kind: typeof ITEM_LINE.SENDING; readonly reply: PendingInboxReply }
  | { readonly kind: typeof ITEM_LINE.UNDELIVERED; readonly reply: UndeliveredReply };

function ItemMessage({
  item,
  line,
  marks,
  reader,
  inbox,
  agent,
  images,
  under,
  onView,
  onMarkUnread,
  later,
  continues,
  settled,
}: {
  item: InboxItem;
  line: ItemLine;
  marks: (messageId: string) => ChatMarks | undefined;
  reader: MessageAuthor | undefined;
  inbox: TaskInboxControl | undefined;
  agent: ItemWriter;
  images: InboxImageReads;
  under?: ReactNode;
  onView: (() => void) | undefined;
  onMarkUnread: (message: InboxMessage) => void;
  later: (messageId: string) => MessageLater | undefined;
  continues: boolean;
  settled: SettledSaid | undefined;
}): ReactNode {
  if (line.kind !== ITEM_LINE.HELD) {
    const held: HeldReply =
      line.kind === ITEM_LINE.SENDING
        ? { sending: true, reply: line.reply }
        : { sending: false, reply: line.reply };

    return inbox === undefined ? null : (
      <HeldReplyMessage
        held={held}
        item={item}
        inbox={inbox}
        author={reader}
        continues={continues}
      />
    );
  }

  return (
    <HeldItemMessage
      item={item}
      message={line.message}
      marks={marks(line.message.id)}
      agent={agent}
      images={images}
      under={under}
      onView={onView}
      onMarkUnread={() => onMarkUnread(line.message)}
      continues={continues}
      settled={settled}
      later={later(line.message.id)}
    />
  );
}

function newerItem(
  one: InboxItem | undefined,
  other: InboxItem | undefined,
): InboxItem | undefined {
  if (one === undefined || other === undefined) return one ?? other;

  if (one.revision !== other.revision) return one.revision > other.revision ? one : other;

  return other.updatedAt > one.updatedAt ? other : one;
}

export interface CardDoors {
  readonly tasks: TasksControl;
  readonly agents: AgentsControl;
  readonly acts: FeedActs;
  readonly resolve: InboxResolver;
  readonly onViewThread: ((viewed: ViewedThread) => void) | undefined;
}

interface CardFoldChoice {
  readonly open: boolean;
  readonly asks: readonly string[];
}

interface CardFolds {
  readonly chosen: Store<ReadonlyMap<string, CardFoldChoice>>;
  readonly onChoose: (key: string, choice: CardFoldChoice) => void;
}

interface CardFoldPlace {
  readonly folds: CardFolds;
  readonly openAtFirst: boolean;
}

const NO_CHOSEN_FOLDS = new Store<ReadonlyMap<string, CardFoldChoice>>(
  new Map<string, CardFoldChoice>(),
);

const CardFoldsContext = createContext<CardFoldPlace | undefined>(undefined);

function cardFolds(): CardFolds {
  const chosen = new Store<ReadonlyMap<string, CardFoldChoice>>(new Map<string, CardFoldChoice>());

  return {
    chosen,
    onChoose: (key, choice) => chosen.setState((was) => new Map([...was, [key, choice]])),
  };
}

export interface CardFoldPlaces {
  readonly open: CardFoldPlace;
  readonly handled: CardFoldPlace;
}

export function useCardFoldPlaces(): CardFoldPlaces {
  const [places] = useState(() => ({
    open: { folds: cardFolds(), openAtFirst: true },
    handled: { folds: cardFolds(), openAtFirst: false },
  }));

  return places;
}

export function CardFoldsIn({
  place,
  children,
}: {
  place: CardFoldPlace;
  children: ReactNode;
}): React.JSX.Element {
  return <CardFoldsContext.Provider value={place}>{children}</CardFoldsContext.Provider>;
}

export function openAsksOf(rows: readonly InboxRow[]): readonly string[] {
  return rows.flatMap((row) =>
    row.status === INBOX_STATUS.OPEN
      ? [row.id, ...row.digest.openAsks.map((message) => message.id)]
      : [],
  );
}

function foldOpen(
  choice: CardFoldChoice | undefined,
  asks: readonly string[],
  openAtFirst: boolean,
): boolean {
  if (choice === undefined) return openAtFirst;

  if (!choice.open && asks.some((ask) => !choice.asks.includes(ask))) return true;

  return choice.open;
}

export function useCardFold(key: string, asks: readonly string[]): FeedCardFold | undefined {
  const place = useContext(CardFoldsContext);
  const chosen = useSelector(place?.folds.chosen ?? NO_CHOSEN_FOLDS, (held) => held.get(key));
  const open = foldOpen(chosen, asks, place?.openAtFirst ?? true);

  return place === undefined
    ? undefined
    : { open, onToggle: () => place.folds.onChoose(key, { open: !open, asks }) };
}

function settleEntry(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  settle: FeedSettle<InboxRow> | undefined,
  acts: FeedActs,
  resolve: InboxResolver,
): void {
  if (settle === undefined) {
    readEntry(entry, acts);

    return;
  }

  if (settle.kind === FEED_SETTLE.MARK_DONE) {
    if (entry.kind !== FEED_ENTRY.MANAGER_THREAD) return;
    readEntry(entry, acts);
    acts.doneThread({
      agentId: entry.thread.agentId,
      thread: entry.thread.rootId,
      title: feedEntryTitle(entry) ?? "",
    });

    return;
  }

  const closing = new Set(settle.items.map((item) => item.id));

  if (entry.kind === FEED_ENTRY.MANAGER_THREAD) {
    readEntry({ ...entry, asks: entry.asks.filter(({ item }) => !closing.has(item.id)) }, acts);
  }

  resolve(settle.items, settle.words);
}

interface CardStanding {
  readonly standing?: FeedCardStanding | undefined;
  readonly fold?: FeedCardFold | undefined;
}

function useCardStanding(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  { tasks, acts, resolve }: CardDoors,
): CardStanding {
  const now = useMinute();
  const fold = useCardFold(entry.key, openAsksOf(feedEntryRead(entry).items));
  const mark = feedEntryMark(entry, tasks.me, now);

  if (mark === undefined) return { fold };
  const { status, label, settled, reason, settle } = mark;

  if (settled !== undefined) return { standing: { status, label, settled: reason }, fold };

  return {
    fold,
    standing: {
      status,
      label,
      press: {
        onPress: () => settleEntry(entry, settle, acts, resolve),
        command: APP_COMMAND.RESOLVE,
      },
    },
  };
}

export interface ViewedThread {
  readonly tab: InboxThreadStripTab;
  readonly unread: boolean;
}

function itemInboxInput(
  held: ItemHeld,
  readerId: string | undefined,
  agents: AgentsControl,
): Parameters<typeof useTaskInbox>[0] {
  const task = holderTask(held.holder);

  return {
    taskId: task?.id,
    agentId: task === undefined ? held.agentId : undefined,
    shown: false,
    waiting: false,
    readerId,
    agents,
  };
}

interface ItemHeld {
  readonly holder: InboxAnyHolder;
  readonly agentId: string;
}

type FeedItemInboxes = ItemInboxes<TaskInboxControl, ItemHeld>;

const ItemInboxesContext = createContext<FeedItemInboxes | undefined>(undefined);

function ItemInboxHost({
  inboxes,
  itemId,
  held,
  readerId,
  agents,
}: {
  inboxes: FeedItemInboxes;
  itemId: string;
  held: ItemHeld;
  readerId: string | undefined;
  agents: AgentsControl;
}): null {
  const inbox = useKeptWhile(useTaskInbox(itemInboxInput(held, readerId, agents)), sameFields);
  const sending = inbox.sending.has(itemId) || inbox.queuedOn.has(itemId);
  const heldNow = useRef(held);
  heldNow.current = held;

  useLayoutEffect(() => {
    inboxes.set(itemId, inbox);

    return () => inboxes.letGo(itemId, inbox);
  }, [inboxes, itemId, inbox]);

  useLayoutEffect(
    () => (sending ? inboxes.claim(itemId, heldNow.current) : undefined),
    [sending, inboxes, itemId],
  );

  return null;
}

const NO_CLAIMS: ReadonlyMap<string, ItemHeld> = new Map();

function sameItemHeld(one: ItemHeld, other: ItemHeld): boolean {
  return (
    one.agentId === other.agentId && holderTask(one.holder)?.id === holderTask(other.holder)?.id
  );
}

export function FeedThreadsProvider({
  readerId,
  agents,
  tasks,
  onOpenFile,
  children,
}: {
  readerId: string | undefined;
  agents: AgentsControl;
  tasks: TasksControl;
  onOpenFile?: SharedOpenFile | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const [claimed, setClaimed] = useState(NO_CLAIMS);

  const [inboxes] = useState(() =>
    itemInboxes<TaskInboxControl, ItemHeld>(setClaimed, sameItemHeld),
  );

  useLayoutEffect(() => {
    inboxes.show();

    return () => inboxes.hide();
  }, [inboxes]);

  const naming = useMemo(
    () => ({ typedNames: tasks.typedNames, models: agents.models }),
    [tasks.typedNames, agents.models],
  );

  return (
    <SharedMentionsProvider
      workspace={tasks.workspace}
      workspaces={tasks.workspaces}
      naming={naming}
      me={readerId}
      onOpenTask={tasks.onShowMention}
      onOpenFile={onOpenFile}
    >
      <ItemInboxesContext value={inboxes}>
        {[...claimed].map(([itemId, held]) => (
          <ItemInboxHost
            key={itemId}
            inboxes={inboxes}
            itemId={itemId}
            held={held}
            readerId={readerId}
            agents={agents}
          />
        ))}
        {children}
      </ItemInboxesContext>
    </SharedMentionsProvider>
  );
}

interface TaskThreadProps {
  holder: InboxAnyHolder;
  row: InboxRow;
  unread: boolean;
  whole: InboxItem | undefined;
  tasks: TasksControl;
  agents: AgentsControl;
  marks: InboxReadMarks;
  allReplies: boolean;
  onView: (() => void) | undefined;
  boxed: boolean;
  frame: (messages: ReactNode, box: ReactNode, keys: readonly string[]) => ReactNode;
}

function HeldTaskThread({
  inboxes,
  ...props
}: TaskThreadProps & {
  inboxes: FeedItemInboxes;
  skills: SkillSource | undefined;
}): React.JSX.Element {
  const itemId = props.row.id;
  const { boxed } = props;
  const held = useRef<ItemHeld>({ holder: props.holder, agentId: props.row.agentId });
  held.current = { holder: props.holder, agentId: props.row.agentId };

  useLayoutEffect(
    () => (boxed ? inboxes.claim(itemId, held.current) : undefined),
    [boxed, inboxes, itemId],
  );

  const subscribe = useCallback(
    (heard: () => void) => inboxes.subscribe(itemId, heard),
    [inboxes, itemId],
  );

  const inbox = useSyncExternalStore(subscribe, () => inboxes.get(itemId));

  return <TaskThreadBody {...props} inbox={inbox} />;
}

function OwnTaskThread(
  props: TaskThreadProps & { skills: SkillSource | undefined },
): React.JSX.Element {
  const inbox = useTaskInbox(
    itemInboxInput(
      { holder: props.holder, agentId: props.row.agentId },
      props.tasks.me,
      props.agents,
    ),
  );

  return <TaskThreadBody {...props} inbox={inbox} />;
}

function TaskThread(props: TaskThreadProps): React.JSX.Element {
  const inboxes = useContext(ItemInboxesContext);
  const { holder } = props;
  const skills = usePlaceSkills(holderWorkspaceId(holder), holderRepository(holder));

  return (
    <HolderPlaceMentions holder={holder}>
      <PlaceSkillFiles source={skills}>
        {inboxes === undefined ? (
          <OwnTaskThread {...props} skills={skills} />
        ) : (
          <HeldTaskThread {...props} inboxes={inboxes} skills={skills} />
        )}
      </PlaceSkillFiles>
    </HolderPlaceMentions>
  );
}

function replyGone(itemId: string): void {
  showToast({
    replayUnmasked: true,
    words: THREAD_MESSAGE_GONE,
    tone: STATUS_TONE.DANGER,
    failure: {
      surface: FAILURE_SURFACE.MESSAGE_REVEAL,
      cause: FAILURE_CONDITION.GONE,
      about: { inboxItemId: itemId },
      refused: true,
    },
  });
}

function landWithin(
  scope: HTMLElement | null,
  messageId: string,
  then: (row: HTMLElement) => void,
): boolean {
  const row = scope === null ? undefined : messageElement(scope, messageId);

  if (row === undefined) return false;
  const scroller = scrollerOf(row);

  if (scroller !== undefined) {
    centerWithin(scroller, row);
    scroller.dispatchEvent(new Event("scroll"));
  }

  then(row);

  return true;
}

function TaskThreadBody({
  holder,
  row,
  unread,
  whole,
  tasks,
  agents,
  marks,
  allReplies,
  onView,
  boxed,
  frame,
  inbox,
  skills,
}: TaskThreadProps & {
  inbox: TaskInboxControl | undefined;
  skills: SkillSource | undefined;
}): React.JSX.Element {
  const readerId = tasks.me;
  const reader = useReaderAuthor(readerId);
  const { agents: listed } = useTaskListCollections();
  const agentRow = useTaskListRow(listed, row.agentId);

  const holdingTask = holderTask(holder);

  const writer: ItemWriter = {
    subject: agentRow === undefined ? undefined : listedSubject(agentRow, agents.models, readerId),
    name: agentRow === undefined ? holderName(holder) : agentName(agentRow, agents.models),
    face: "agent" in holder ? holder.agent.face : undefined,
    models: agents.models,
    onOpen: () =>
      holdingTask === undefined
        ? tasks.agentView.onOpen(row.agentId)
        : tasks.onShowAgent(holdingTask.id, row.agentId),
  };

  const readInboxImage = agents.readInboxImage;

  const ownImages = useMemo<InboxImageReads>(
    () => ({ read: (itemId, attachmentId) => readInboxImage({ itemId, attachmentId }) }),
    [readInboxImage],
  );

  const images = inbox?.images ?? ownImages;

  const held = [...(inbox?.board.open ?? []), ...(inbox?.board.settled ?? [])].find(
    (each) => each.id === row.id,
  );

  const sentOn = inbox?.sentOn;

  const picked = useKeptThread(newerItem(held, whole));

  const item = useMemo(
    () => (picked === undefined || sentOn === undefined ? picked : sentOn(picked)),
    [picked, sentOn],
  );

  const [earlierOpen, openEarlier] = useEarlierOpen(row.id, allReplies);
  const scope = useRef<HTMLDivElement>(null);

  const { thread, pending, undelivered, answering, older, marksOf } = useItemThread(
    item,
    row.agentId,
    holderWorkspaceId(holder),
    inbox,
    readerId,
  );

  const noteMarking: ItemMarking = {
    marksOf,
    agent: { agentId: row.agentId, face: writer.face, onOpen: writer.onOpen },
  };

  const finding = useFindOpen();

  const { resolves, quiet } = useMemo(
    () => (item === undefined ? NO_ASK_EVENTS : chatThreadAsk(item, thread)),
    [item, thread],
  );

  const drawnThread = useMemo(() => {
    const notes = new Set(resolves.flatMap(({ note }) => (note === undefined ? [] : [note.id])));

    return notes.size === 0 ? thread : thread.filter((each) => !notes.has(each.id));
  }, [thread, resolves]);

  const resolvedAfter = useMemo(() => {
    const after = new Map<string, ChatAskResolve[]>();

    for (const resolve of resolves) {
      const stands = drawnThread.findLast((each) => each.createdAt <= resolve.at) ?? drawnThread[0];

      if (stands !== undefined) after.set(stands.id, [...(after.get(stands.id) ?? []), resolve]);
    }

    return after;
  }, [resolves, drawnThread]);

  const setAsideAsks = useMemo(() => inboxSetAsideAsks(thread), [thread]);

  const withdrawNotes = useMemo(
    () =>
      new Set(
        (quiet ?? []).flatMap(({ note }) =>
          note !== undefined && drawnThread.some((each) => each.id === note.id) ? [note.id] : [],
        ),
      ),
    [quiet, drawnThread],
  );

  const quietAfter = useMemo(() => {
    const after = new Map<string, ChatAskQuiet[]>();

    for (const event of quiet ?? []) {
      if (event.note !== undefined && withdrawNotes.has(event.note.id)) continue;

      const asked =
        event.kind === CHAT_ASK_QUIET.REPLACED && event.replacement === undefined
          ? drawnThread.find((each) => each.id === event.key)
          : undefined;

      const stands =
        asked ?? drawnThread.findLast((each) => each.createdAt <= event.at) ?? drawnThread[0];

      if (stands !== undefined) after.set(stands.id, [...(after.get(stands.id) ?? []), event]);
    }

    return after;
  }, [quiet, drawnThread, withdrawNotes]);

  const [root, ...replies] = drawnThread;
  const lineRoot = root === undefined ? undefined : itemLineMessage(root, readerId);
  const lineReplies = replies.map((each) => itemLineMessage(each, readerId));

  const {
    line,
    drawn: drawnLine,
    belowWrote,
    move: moveLine,
    holds: lineHolds,
  } = useNewLine(row.id, item !== undefined && boxed, {
    root: lineRoot,
    replies: lineReplies,
    unread,
    readThrough:
      item?.readThrough === undefined
        ? null
        : splittingReadThrough(
            lineRoot === undefined ? lineReplies : [lineRoot, ...lineReplies],
            item.readThrough,
          ),
  });

  const [marked, setMarked] = useState<
    { readonly line: NewLine; readonly holds: NewLineHolds } | undefined
  >(undefined);

  const markedLine = marked?.holds === lineHolds ? marked : undefined;

  const marking = useRef<
    | {
        unmarked: NewLine;
        accepted: { readonly line: NewLine } | undefined;
        readonly holds: NewLineHolds;
      }
    | undefined
  >(undefined);

  const picks = useRef(0);
  const lineNow = markedLine === undefined ? drawnLine : belowWrote(markedLine.line);
  const newFrom = cardNewFrom(root, lineReplies, lineNow);
  const from = newFrom ?? replies.length;
  const revealAsked = useItemMessageAsked(row.id);

  if (revealAsked !== undefined && !earlierOpen) openEarlier();

  const unfolded = earlierOpen || finding;

  const latest = useShownReplies(
    row.id,
    item !== undefined && boxed,
    replies.slice(Math.max(0, from - 1)),
    true,
  );

  const asking = openAskOf(thread);
  const askedAt = replies.findIndex((each) => each.id === asking?.message.id);
  const replyIds = new Set(replies.map((each) => each.id));
  const folded = replies.length - latest.filter((each) => replyIds.has(each.id)).length;
  const askFloor = askedAt < 0 ? folded : askedAt;
  const skipped = unfolded ? 0 : Math.min(folded, askFloor);
  const shown = replies.slice(skipped);

  const keys = useMemo(() => {
    const [first, ...rest] = drawnThread;
    const drawn = first === undefined ? [] : [first, ...rest.slice(skipped)];

    return drawn.flatMap((each) => [
      each.id,
      ...(resolvedAfter.get(each.id) ?? []).map((resolve) => resolve.id),
    ]);
  }, [drawnThread, skipped, resolvedAfter]);

  const newAt =
    newFrom === undefined || newFrom === 0
      ? undefined
      : newLineAt(
          shown.map((each) => itemLineMessage(each, readerId)),
          lineNow,
        );

  const [markingUnread, setMarkingUnread] = useState(false);

  if (markingUnread && isUnread(row)) setMarkingUnread(false);

  const lineUnread = isUnread(row) || markingUnread;

  const markUnreadFrom = (message: InboxMessage) => {
    const moved = { id: message.id, at: message.createdAt };
    setMarkingUnread(true);

    if (marking.current?.holds !== lineHolds) {
      marking.current = { unmarked: line, accepted: undefined, holds: lineHolds };
    }

    const standing = marking.current;
    picks.current += 1;
    const pick = picks.current;
    moveLine(moved);
    setMarked({ line: moved, holds: lineHolds });
    void marks
      .onMarkUnreadFrom(row, { messageId: message.id, sentAt: message.createdAt })
      .then((kept) => {
        if (kept.kept) {
          standing.accepted = { line: moved };

          return;
        }

        if (pick !== picks.current) return;
        setMarkingUnread(false);
        moveLine(standing.accepted === undefined ? standing.unmarked : standing.accepted.line);
        setMarked(
          standing.accepted === undefined ? undefined : { ...standing.accepted, holds: lineHolds },
        );
      });
  };

  const newId = newAt === undefined ? undefined : shown[newAt]?.id;
  const ask = item === undefined ? undefined : chatAskOf(item, readerId);
  const otherAskedAt = ask?.kind === CHAT_ASK.OTHER ? asking?.message.id : undefined;

  const askUnder =
    ask?.kind === CHAT_ASK.OTHER ? (
      <HeldControls
        ask={ask.ask}
        title={ask.item.title}
        draft={inbox?.draftOf(ask.item) ?? EMPTY_INBOX_DRAFT}
      />
    ) : null;

  const setup = setupThreadCard(thread);

  const underOf = (message: InboxMessage) => {
    if (item !== undefined && message.id === setup?.messageId) {
      return (
        <SetupAskCard
          item={item}
          found={setup}
          inbox={inbox}
          readerId={readerId}
          workspaceId={holderWorkspaceId(holder)}
        />
      );
    }

    if (message.id === otherAskedAt) return askUnder;
    const held = setAsideAsks.get(message.id);

    return held === undefined ? undefined : (
      <HeldControls ask={held} title={item?.title} draft={EMPTY_INBOX_DRAFT} faded />
    );
  };

  const laters = useMessageLaters();

  useMessageReveal({
    itemId: row.id,
    shown: tasks.shown,
    caughtUp: item !== undefined,
    whole: older.load === undefined,
    olderFailed: older.failed,
    loadOlder: () => older.load?.(),
    pages: drawnThread.length,
    settled: true,
    drawn: (messageId) => drawnThread.some((each) => each.id === messageId),
    bringIn: (messageId, then) => landWithin(scope.current, messageId, then),
    gone: () => replyGone(row.id),
  });

  const afterwards = (each: InboxMessage) =>
    resolvedAfter.has(each.id) || quietAfter.has(each.id) || withdrawNotes.has(each.id)
      ? [RUN_BREAK]
      : [];

  const continuing = continuingKeys(
    [
      ...(root === undefined
        ? []
        : [{ key: root.id, mark: inboxRunMark(root) }, ...afterwards(root)]),
      ...(skipped > 0 || older.load !== undefined || older.failed ? [RUN_BREAK] : []),
      ...shown.flatMap((each) => [
        ...(each.id === newId ? [RUN_BREAK] : []),
        { key: each.id, mark: inboxRunMark(each) },
        ...afterwards(each),
      ]),
      ...undelivered.map(() => RUN_BREAK),
    ],
    pending.map((reply) => pendingSendingMark(reply, readerId)),
  );

  const lineOf = (key: string, line: ItemLine) =>
    answering === undefined ? null : (
      <ItemMessage
        key={key}
        item={answering}
        line={line}
        marks={marksOf}
        reader={reader}
        inbox={inbox}
        agent={writer}
        images={images}
        under={line.kind === ITEM_LINE.HELD ? underOf(line.message) : undefined}
        onView={onView}
        onMarkUnread={markUnreadFrom}
        continues={continuing.has(key)}
        settled={
          line.kind === ITEM_LINE.HELD && withdrawNotes.has(line.message.id)
            ? SETTLED_SAID.WITHDREW
            : undefined
        }
        later={(messageId) => laters(itemLaterSubject(answering.id, messageId))}
      />
    );

  const message = (each: InboxMessage, folded = false) => (
    <>
      {lineOf(each.id, { kind: ITEM_LINE.HELD, message: each })}
      {item === undefined || folded
        ? null
        : (resolvedAfter.get(each.id) ?? []).map((resolve) => (
            <AskResolvedMessage
              key={resolve.id}
              item={item}
              resolve={resolve}
              images={images}
              marking={noteMarking}
            />
          ))}
      {(folded ? [] : (quietAfter.get(each.id) ?? [])).map((quiet) => (
        <FeedQuietMessage
          key={quiet.key}
          quiet={quiet}
          writer={{ kind: FEED_WRITER.AGENT, ...writer }}
        />
      ))}
    </>
  );

  if (item === undefined) return <>{frame(null, null, keys)}</>;

  return (
    <InboxPictures itemId={item.id} control={images}>
      {frame(
        <div ref={scope} className="contents">
          <ThreadFromMessage from={row.fromMessage} readerId={readerId} />
          {root !== undefined && newFrom === 0 ? (
            <NewRule unread={lineUnread} lands={allReplies} />
          ) : null}
          {root === undefined ? null : message(root, skipped > 0)}
          {skipped === 0 ? <ThreadOlderLine older={older} /> : null}
          <EarlierFold count={skipped} onOpen={openEarlier} />
          {shown.map((each) => (
            <div key={each.id} className="contents">
              {each.id === newId ? <NewRule unread={lineUnread} lands={allReplies} /> : null}
              {message(each)}
            </div>
          ))}
          {undelivered.map((reply) => lineOf(reply.key, { kind: ITEM_LINE.UNDELIVERED, reply }))}
          {pending.map((reply) => lineOf(reply.key, { kind: ITEM_LINE.SENDING, reply }))}
        </div>,
        !boxed || inbox === undefined || setup !== undefined ? null : (
          <ItemReplyBox
            inbox={inbox}
            agents={agents}
            readerId={readerId}
            item={item}
            ask={ask?.kind === CHAT_ASK.READER ? ask.ask : undefined}
            agent={agentRow}
            skills={skills}
            keywords={answerKeywords(holder, item)}
            replyScope={scope}
          />
        ),
        keys,
      )}
    </InboxPictures>
  );
}

export interface FeedCardRanked {
  readonly mark: ReactNode;
  readonly need: string | undefined;
  readonly why?: ReactNode;
}

function TaskThreadCard({
  entry,
  whole,
  doors,
  near,
  ranked,
}: {
  entry: FeedTaskThread<InboxAnyHolder, InboxRow>;
  whole: InboxItem | undefined;
  doors: CardDoors;
  near: boolean;
  ranked?: FeedCardRanked | undefined;
}): React.JSX.Element {
  const { tasks, agents, acts, onViewThread } = doors;
  const { holder } = entry;
  const { standing, fold } = useCardStanding(entry, doors);
  const current = useCurrentCard(entry.key);
  const title = useFeedTitle(entry);
  const removeDue = removeDueOf(entry, useDueLaterClear());
  const task = holderTask(holder);
  const place = useItemPlace(holder, tasks);
  const inboxes = useContext(ItemInboxesContext);
  const pane = usePaneDrop();
  const reach = useRef<HTMLDivElement>(null);
  useHandedDrops(entry.key, (drop) => inReach(reach.current) && pane.take(drop), pane.open);
  usePlaceName(entry.key, place);

  const drafted: ItemDrafted =
    inboxes === undefined
      ? undefined
      : (item) => {
          const control = inboxes.get(item.id);

          return control === undefined || holdsDraft(control.draftOf(item));
        };

  const openPlace = () => {
    readEntry(entry, acts, drafted);

    if (task === undefined) tasks.agentView.onOpen(entry.item.agentId);
    else tasks.onShowTask(task.id);
  };

  const viewThread =
    onViewThread === undefined
      ? openPlace
      : () => {
          onViewThread({
            tab: inboxThreadTab(entry.item.id, entry.item.agentId),
            unread: entry.unread,
          });
          readEntry(entry, acts, drafted);
        };

  return (
    <FeedCard
      current={current}
      place={place}
      title={title?.drawn}
      titleWords={title?.words}
      drop={{ target: pane.target, overlay: <PaneDropOverlay pane={pane} /> }}
      glyph={<PlaceMark entity={holderEntity(holder, entry.item.agentId)} name={place} />}
      onOpenPlace={openPlace}
      unread={entry.unread}
      need={ranked?.need ?? (entry.need === undefined ? undefined : FEED_NEED_WORDS[entry.need])}
      mark={ranked?.mark}
      reminder={feedReminderMark(entry, removeDue)}
      standing={standing}
      fold={fold}
    >
      <PaneTakers pane={pane}>
        <div ref={reach} className="contents">
          <CardOptionKeys current={current}>
            <TaskThread
              holder={holder}
              row={entry.item}
              unread={isUnread(entry.item)}
              whole={whole}
              tasks={tasks}
              agents={agents}
              marks={acts.marks}
              allReplies={false}
              onView={viewThread}
              boxed={near}
              frame={(messages, box) => (
                <>
                  {messages}
                  <RankedWhyPart>{ranked?.why}</RankedWhyPart>
                  <ReplyBoxPart>{box}</ReplyBoxPart>
                </>
              )}
            />
          </CardOptionKeys>
        </div>
      </PaneTakers>
    </FeedCard>
  );
}

export function InboxThreadTab({
  itemId,
  groups,
  whole,
  unread,
  tasks,
  agents,
  marks,
}: {
  itemId: string;
  groups: readonly InboxGroup<InboxAnyHolder>[];
  whole: ReadonlyMap<string, InboxItem>;
  unread: boolean;
  tasks: TasksControl;
  agents: AgentsControl;
  marks: InboxReadMarks;
}): React.JSX.Element {
  const found = groups
    .flatMap(({ holder, items }) => items.map((row) => ({ holder, row })))
    .find(({ row }) => row.id === itemId);

  const [shownUnread] = useState(() => unread || found?.row.unread === true);

  useReadOnOpen({
    shown: tasks.shown ? found?.row : undefined,
    chosen: undefined,
    active: false,
    marks,
  });

  return (
    <AgentTabFrame label={TAB_WORDS.THREAD} drops>
      {found === undefined ? (
        <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />}>
          {THREAD_WORDS.GONE}
        </EmptyState>
      ) : (
        <TaskThread
          holder={found.holder}
          row={found.row}
          unread={shownUnread}
          whole={whole.get(itemId)}
          tasks={tasks}
          agents={agents}
          marks={marks}
          allReplies
          onView={undefined}
          boxed
          frame={(messages, box, keys) => (
            <>
              <Conversation keys={keys}>
                <ConversationContent>
                  <div className="flex min-w-0 flex-col gap-tight-gap">{messages}</div>
                </ConversationContent>
                <ConversationScrollButton />
              </Conversation>
              <AgentTabFoot>{box}</AgentTabFoot>
            </>
          )}
        />
      )}
    </AgentTabFrame>
  );
}

function ThreadMessageLine({
  thread,
  message,
  answer,
  manager,
  models,
  readerId,
  edit,
  react,
  pin,
  onOpenManager,
  onView,
  onMarkUnread,
  later,
  continues,
}: {
  thread: ManagerThreadView;
  message: ManagerThreadMessage;
  answer: ChatLineAnswer;
  manager: ListedAgent | undefined;
  models: AgentsControl["models"];
  readerId: string | undefined;
  edit: ChatEdit;
  react: ChatReact;
  pin: ChatPin;
  onOpenManager: () => void;
  onView: () => void;
  onMarkUnread: () => void;
  later: MessageLater | undefined;
  continues: boolean;
}): React.JSX.Element {
  const byManager = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;

  const resolve = useMessageResolve(message.id);
  const removeThread = useChatThreadDelete(thread.agentId);

  const actions = useChatRowActions({
    agentId: thread.agentId,
    message,
    answer,
    readerId,
    edit,
    react,
    pin,
    onThread: onView,
    link: { kind: LINK_DESTINATION.MESSAGE, agentId: thread.agentId, messageId: message.id },
    onMarkUnread,
    resolve,
    later,
    deleteThread: threadDeleteOffer(message, readerId, thread.replyCount, removeThread),
  });

  const writer: FeedWriter = byManager
    ? {
        kind: FEED_WRITER.AGENT,
        subject: manager === undefined ? undefined : listedSubject(manager, models, readerId),
        name: message.authorName,
        face: thread.managerFace ?? undefined,
        models,
        onOpen: onOpenManager,
      }
    : {
        kind: FEED_WRITER.PERSON,
        who:
          message.authorUserId === null
            ? undefined
            : { userId: message.authorUserId, name: message.authorName },
        slackAuthor: chatSlackAuthor(message),
        via: writeViaOf(message),
      };

  return (
    <ChatThreadMessage
      agentId={thread.agentId}
      message={message}
      answer={answer}
      writer={writer}
      continues={continues}
      later={later?.mark}
      actions={actions}
      under={
        <>
          <ChatMessageAsk messageId={message.id} />
          <ChatReactions
            message={message}
            react={react}
            agent={{
              agentId: thread.agentId,
              face: thread.managerFace ?? undefined,
              onOpen: onOpenManager,
            }}
          />
        </>
      }
    />
  );
}

function managerCardLines(
  thread: ManagerThreadView,
  asks: ManagerAsks | undefined,
): ReturnType<typeof feedThreadLines<ManagerThreadMessage, InboxItem>> {
  const held = [thread.root, ...thread.askedEarlier, ...thread.replies];

  const threadAsks: ChatThreadAsk<InboxItem>[] = held.flatMap((message) => {
    const item = asks?.byMessage.get(message.id);

    return item === undefined ? [] : [chatThreadAsk(item, item.thread ?? NO_MESSAGES)];
  });

  return feedThreadLines(thread, held, threadAsks);
}

interface ManagerAsksRead {
  readonly manager: ListedAgent | undefined;
  readonly asks: ManagerAsks | undefined;
  readonly skills: SkillSource | undefined;
  readonly managerAgents: AgentsControl;
}

function useManagerAsks(
  managerId: string,
  tasks: TasksControl,
  agents: AgentsControl,
): ManagerAsksRead {
  const readerId = tasks.me;
  const { agents: listed } = useTaskListCollections();
  const manager = useTaskListRow(listed, managerId);

  const skills = usePlaceSkills(
    manager?.workspaceId ?? tasks.workspace?.id,
    manager?.repository ?? null,
  );

  const managerAgents = useMemo(() => ({ ...agents, readSkills: skills }), [agents, skills]);

  const inbox = useTaskInbox({
    taskId: undefined,
    agentId: managerId,
    shown: tasks.shown,
    waiting: false,
    readerId,
    agents: managerAgents,
  });

  const { open, settled } = inbox.board;
  const onResolve = useInboxResolver();

  const asks: ManagerAsks | undefined = useMemo(
    () =>
      manager === undefined
        ? undefined
        : {
            byMessage: chatAsksByMessage([...open, ...settled], managerId),
            inbox,
            agents: managerAgents,
            readerId,
            workspaceId: manager.workspaceId,
            onResolve,
          },
    [manager, open, settled, managerId, inbox, managerAgents, readerId, onResolve],
  );

  return { manager, asks, skills, managerAgents };
}

export function FeedManagerThreadTab({
  tab,
  tasks,
  agents,
  opened,
}: {
  tab: ThreadStripTab;
  tasks: TasksControl;
  agents: AgentsControl;
  opened?: ThreadOpening | undefined;
}): React.JSX.Element | null {
  const { manager, asks, skills, managerAgents } = useManagerAsks(tab.manager, tasks, agents);

  if (manager === undefined) return null;

  return (
    <ManagerAsksProvider value={asks}>
      <AgentPlaceMentions agent={manager}>
        <PlaceSkillFiles source={skills}>
          <LazyBoundary
            key={tab.thread}
            fallback={<ManagerThreadTabSkeleton />}
            loaded={managerChatLoaded}
            landedFailure={LANDED_FAILURE.PASSED_UP}
          >
            <MANAGER_THREAD_TAB
              agent={manager}
              control={managerAgents}
              shown={tasks.shown}
              root={tab.thread}
              opened={opened}
            />
          </LazyBoundary>
        </PlaceSkillFiles>
      </AgentPlaceMentions>
    </ManagerAsksProvider>
  );
}

function openedEarlierOf(
  held: readonly ManagerChatLiveMessage[],
  thread: ManagerThreadView,
  recent: readonly ManagerThreadMessage[],
  latest: readonly ManagerThreadMessage[],
): readonly ManagerThreadMessage[] {
  const drawn = new Set(latest.map((reply) => reply.id));
  const oldest = Math.min(...recent.map((reply) => reply.seq));

  return held
    .filter(
      (message) =>
        message.threadRoot === thread.rootId && message.seq < oldest && !drawn.has(message.id),
    )
    .toSorted((one, other) => one.seq - other.seq)
    .map((message): ManagerThreadMessage => ({ ...message, agentId: thread.agentId }));
}

function heldRepliesOf(thread: ManagerThreadView): readonly ManagerThreadMessage[] {
  return [...thread.askedEarlier, ...thread.replies].toSorted((one, other) => one.seq - other.seq);
}

function openAskOnward(
  replies: readonly ManagerThreadMessage[],
  asks: ManagerAsks | undefined,
  readerId: string | undefined,
): readonly ManagerThreadMessage[] {
  const opened = replies.findIndex((reply) => {
    const item = asks?.byMessage.get(reply.id);

    return item !== undefined && chatAskOf(item, readerId) !== undefined;
  });

  return opened < 0 ? [] : replies.slice(opened);
}

interface CardPinned {
  readonly onUnpin: () => void;
}

function ManagerThreadCard({
  entry,
  doors,
  near,
  pinned,
  ranked,
}: {
  entry: FeedManagerThread<InboxAnyHolder, InboxRow>;
  doors: CardDoors;
  near: boolean;
  pinned?: CardPinned | undefined;
  ranked?: FeedCardRanked | undefined;
}): React.JSX.Element {
  const { tasks, agents, acts } = doors;
  const readerId = tasks.me;
  const current = useCurrentCard(entry.key);
  const title = useFeedTitle(entry);
  const handling = useCardStanding(entry, doors);
  const pane = usePaneDrop();
  const reach = useRef<HTMLDivElement>(null);
  useHandedDrops(entry.key, (drop) => inReach(reach.current) && pane.take(drop), pane.open);

  const { chat, threadPage, threadOnDevice, pooledThread, threadRead } = useManagerChatReads(
    entry.thread.agentId,
    near,
    near ? entry.thread.rootId : undefined,
  );

  const [earlierOpen, openEarlier] = useEarlierOpen(entry.key, false);
  const heldThreadOlder = useMutation(actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_OLDER));
  const threadOlder = threadOnDevice ? pooledThread.older : heldThreadOlder;

  const read = useMemo(
    () => cardThreadOf(entry.thread, chat?.messages, threadPage, readerId),
    [entry.thread, chat?.messages, threadPage, readerId],
  );

  const {
    manager,
    asks: boardAsks,
    skills,
    managerAgents,
  } = useManagerAsks(read.agentId, tasks, agents);

  const threadAsks = threadPage?.asks;

  const asks = useMemo(
    () => withThreadAsks(boardAsks, threadAsks, read.agentId),
    [boardAsks, threadAsks, read.agentId],
  );

  const held = heldRepliesOf(read);
  const asking = openAskOnward(held, asks, readerId);
  const askingIds = new Set(asking.map((reply) => reply.id));
  const drawable = held.filter((reply) => askingIds.has(reply.id) || read.replies.includes(reply));

  const { drawn: newLine } = useNewLine(entry.key, near, {
    root: threadLineMessage(read.root, readerId),
    replies: drawable.map((each) => threadLineMessage(each, readerId)),
    replyCount: read.replyCount,
    unread: read.unread,
    readThrough: read.readThrough,
    wroteAt: threadWroteAt([read.root, ...held], asks, readerId),
  });

  const newFrom = cardNewFrom(
    read.root,
    read.replies.map((each) => threadLineMessage(each, readerId)),
    newLine,
  );

  const from = newFrom ?? read.replies.length;

  const kept = useShownReplies(entry.key, near, read.replies.slice(Math.max(0, from - 1)), true);
  const newest = new Map(held.map((reply) => [reply.id, reply]));
  const keptIds = new Set(kept.map((reply) => reply.id));

  const pinnedEarlier =
    pinned === undefined ? [] : read.replies.filter((reply) => isChatPinned(reply));

  const unfolded = new Set([...pinnedEarlier, ...asking].map((reply) => reply.id));

  const latest = [
    ...held.filter((reply) => unfolded.has(reply.id) && !keptIds.has(reply.id)),
    ...kept.map((reply) => newest.get(reply.id) ?? reply),
  ].toSorted((one, other) => one.seq - other.seq);

  const shown = earlierOpen
    ? [
        ...openedEarlierOf(
          withThreadReplies(chat?.messages, threadMessagesOf(threadPage)),
          read,
          kept,
          latest,
        ),
        ...latest,
      ].toSorted((one, other) => one.seq - other.seq)
    : latest;

  const shownIds = new Set(shown.map((reply) => reply.id));

  const thread: ManagerThreadView = {
    ...read,
    replies: shown,
    askedEarlier: held.filter((reply) => !shownIds.has(reply.id)),
  };

  const managerName =
    manager === undefined ? thread.root.authorName : agentName(manager, agents.models);

  const scope = useRef<HTMLDivElement>(null);
  const pictures = useAgentPictureDoor(thread.agentId);
  const react = useChatReact(thread.agentId);
  const pin = useChatPin(thread.agentId);

  const editBox = useMemo(
    () => ({ agentId: thread.agentId, keywords: agents.keywords, skills }),
    [thread.agentId, agents.keywords, skills],
  );

  const edit = useChatEdit(editBox);

  const drafted: ItemDrafted =
    asks === undefined ? undefined : (item) => holdsDraft(asks.inbox.draftOf(item));

  const opener = useThreadDoors();

  const viewThread = () => {
    if (opener !== undefined) {
      opener.onOpen({
        agentId: thread.agentId,
        root: thread.rootId,
        mark: { unread: thread.unread, readThrough: thread.readThrough },
      });
      readEntry(entry, acts, drafted);

      return;
    }

    readEntry(entry, acts, drafted);
    tasks.onOpenThread(thread.agentId, thread.rootId);
  };

  const openManager = () => {
    readEntry(entry, acts, drafted);
    tasks.agentView.onOpen(thread.agentId);
  };

  const reacting = {
    agentId: thread.agentId,
    face: thread.managerFace ?? undefined,
    onOpen: openManager,
  };

  const markUnreadFrom = (message: ManagerThreadMessage) =>
    acts.markAgent({
      agentId: thread.agentId,
      readMark: READ_MARK.UNREAD,
      unreadFrom: { messageId: message.id, sentAt: message.createdAt },
      thread: thread.rootId,
    });

  const replied = thread.replies.map((each) => threadLineMessage(each, readerId));

  const newAt = newFrom === undefined || newFrom === 0 ? undefined : newLineAt(replied, newLine);

  const earlier = Math.max(0, thread.replyCount - thread.replies.length);

  const earlierFailed = threadOnDevice
    ? pooledThread.failed
    : threadRead.standing === HELD_STANDING.NEVER_FAILED;

  const earlierReading = earlierOpen && threadPage === undefined && !earlierFailed;
  const earlierBefore = threadPage?.gaps?.[0]?.above ?? threadPage?.before;

  const earlierAsk =
    earlierBefore === undefined
      ? undefined
      : { agentId: thread.agentId, root: thread.rootId, before: earlierBefore };

  const earlierOlderFailed =
    olderAskedHere(
      {
        pending: threadOlder.isPending,
        threw: threadOlder.isError,
        answer: threadOlder.data,
        of: threadOlder.variables,
      },
      earlierAsk,
    ) === OLDER_READ.FAILED;

  const readEarlier = () => {
    if (!earlierOpen) {
      openEarlier();

      return;
    }

    if (earlierFailed) {
      viewThread();

      return;
    }

    if (earlierAsk !== undefined) threadOlder.mutate(earlierAsk);
  };

  const earlierFolded =
    earlierOpen && threadPage !== undefined && earlierBefore === undefined ? 0 : earlier;

  const messages = [thread.root, ...thread.askedEarlier, ...thread.replies].map(
    (message) => message.id,
  );

  const laters = useMessageLaters();
  const onRemoveDue = removeDueOf(entry, useDueLaterClear());

  const line = (message: ManagerThreadMessage, answer: ChatLineAnswer, continues: boolean) => (
    <ThreadMessageLine
      key={message.id}
      thread={thread}
      message={message}
      answer={answer}
      continues={continues}
      manager={manager}
      models={agents.models}
      readerId={readerId}
      edit={edit}
      react={react}
      pin={pin}
      onOpenManager={openManager}
      onView={viewThread}
      onMarkUnread={() => markUnreadFrom(message)}
      later={laters(chatLaterSubject(thread.agentId, message.id))}
    />
  );

  const replyAt = new Map(thread.replies.map((reply, at) => [reply.id, at] as const));
  const landed = useMemo(() => threadClientKeys(read), [read]);
  const cardLines = managerCardLines(thread, asks);

  const cardRun = cardLines.flatMap((each) => {
    if (each.kind !== CHAT_THREAD_LINE.CHAT) return [RUN_BREAK];
    const at = replyAt.get(each.message.id);
    const broken = (at === 0 && earlierFolded > 0) || (at !== undefined && at === newAt);

    return [
      ...(broken ? [RUN_BREAK] : []),
      { key: each.message.id, mark: each.message },
      ...(chatLineSettled(each) === undefined ? [] : [RUN_BREAK]),
    ];
  });

  const continuing = continuingKeys(cardRun);

  const body = (
    <ManagerAsksProvider value={asks}>
      <AsksInThreadProvider value>
        <AgentPicturesProvider value={pictures}>
          <div ref={scope} className="contents">
            {cardLines.map((each) => {
              if (each.kind === CHAT_THREAD_LINE.QUIET) {
                return (
                  <FeedQuietMessage
                    key={each.key}
                    quiet={each.quiet}
                    writer={{
                      kind: FEED_WRITER.AGENT,
                      subject:
                        manager === undefined
                          ? undefined
                          : listedSubject(manager, agents.models, readerId),
                      name: managerName,
                      face: thread.managerFace ?? undefined,
                      models: agents.models,
                      onOpen: openManager,
                    }}
                  />
                );
              }

              if (each.kind === CHAT_THREAD_LINE.RESOLVED) {
                return asks === undefined ? null : (
                  <PooledAskResolved
                    key={each.resolve.id}
                    item={each.item}
                    resolve={each.resolve}
                    images={asks.inbox.images}
                    agent={reacting}
                  />
                );
              }

              if (each.kind === CHAT_THREAD_LINE.INBOX) {
                return asks === undefined ? null : (
                  <PooledAskAnswer
                    key={each.message.id}
                    item={each.item}
                    message={each.message}
                    images={asks.inbox.images}
                    onView={viewThread}
                    onRemoveDue={onRemoveDue}
                    agent={reacting}
                  />
                );
              }

              const at = replyAt.get(each.message.id);

              return (
                <div key={each.message.id} className="contents">
                  {at === 0 ? (
                    <EarlierFold
                      count={earlierFolded}
                      onOpen={readEarlier}
                      busy={earlierReading || threadOlder.isPending}
                      failed={earlierOlderFailed}
                    />
                  ) : null}
                  {(at !== undefined && at === newAt) ||
                  (newFrom === 0 && each.message.id === thread.root.id) ? (
                    <NewRule unread={thread.unread} />
                  ) : null}
                  {line(each.message, chatLineAnswer(each), continuing.has(each.message.id))}
                </div>
              );
            })}
          </div>
        </AgentPicturesProvider>
        <RankedWhyPart>{ranked?.why}</RankedWhyPart>
        {manager === undefined || !near ? null : (
          <LazyBoundary
            fallback={null}
            loaded={managerChatLoaded}
            landedFailure={LANDED_FAILURE.PASSED_UP}
          >
            <MANAGER_THREAD_BOX
              agent={manager}
              control={managerAgents}
              shown={false}
              root={thread.rootId}
              messages={messages}
              replyScope={scope}
              landed={landed}
              runBefore={runEnd(cardRun)}
            />
          </LazyBoundary>
        )}
      </AsksInThreadProvider>
    </ManagerAsksProvider>
  );

  const place =
    thread.managerTitle ?? (manager === undefined ? "" : agentName(manager, agents.models));

  usePlaceName(entry.key, place);

  return (
    <FeedCard
      current={current}
      place={place}
      title={title?.drawn}
      titleWords={title?.words}
      drop={{ target: pane.target, overlay: <PaneDropOverlay pane={pane} /> }}
      glyph={
        <PlaceMark entity={{ kind: ENTITY_KIND.AGENT, agentId: thread.agentId }} name={place} />
      }
      onOpenPlace={openManager}
      unread={entry.unread}
      need={ranked?.need ?? (entry.need === undefined ? undefined : FEED_NEED_WORDS[entry.need])}
      mark={
        ranked?.mark ??
        (thread.root.slackMirrored === true ? <ChatSlackMark message={thread.root} /> : undefined)
      }
      reminder={feedReminderMark(entry, onRemoveDue)}
      standing={handling.standing}
      fold={handling.fold}
      actions={
        pinned === undefined ? undefined : (
          <Tooltip label={CHAT_PINS_TAB_WORDS.UNPIN}>
            <IconButton
              icon={<GLYPH.UNPIN />}
              label={CHAT_PINS_TAB_WORDS.UNPIN}
              size={BUTTON_SIZE.COMPACT}
              onClick={pinned.onUnpin}
            />
          </Tooltip>
        )
      }
    >
      <PaneTakers pane={pane}>
        <div ref={reach} className="contents">
          <CardOptionKeys current={current}>
            {manager === undefined ? (
              <PlaceSkillFiles source={skills}>{body}</PlaceSkillFiles>
            ) : (
              <AgentPlaceMentions agent={manager}>
                <PlaceSkillFiles source={skills}>{body}</PlaceSkillFiles>
              </AgentPlaceMentions>
            )}
          </CardOptionKeys>
        </div>
      </PaneTakers>
    </FeedCard>
  );
}

function LimitedAgentMessage({
  agent,
  failedAt,
  doors,
  entry,
}: {
  agent: ListedAgent;
  failedAt: number;
  doors: CardDoors;
  entry: FeedAgentFailed<ListedAgent>;
}): React.JSX.Element {
  const { tasks, agents, acts } = doors;
  const task = useNamedTask(agent.taskId ?? undefined, tasks.typedNames);
  const label = agentName(agent, agents.models);

  const open = () => {
    readEntry(entry, acts);

    if (agent.taskId === null) tasks.agentView.onOpen(agent.id);
    else tasks.onShowAgent(agent.taskId, agent.id);
  };

  const actions = useMessageActions({
    words: "",
    link:
      agent.taskId === null
        ? { kind: LINK_DESTINATION.AGENT, agentId: agent.id }
        : { kind: LINK_DESTINATION.AGENT, taskId: agent.taskId, agentId: agent.id },
    onMarkUnread: () => acts.markAgent({ agentId: agent.id, readMark: READ_MARK.UNREAD }),
  });

  return (
    <FeedMessage
      messageId={agent.id}
      writer={{
        kind: FEED_WRITER.AGENT,
        subject: listedSubject(agent, agents.models, tasks.me),
        name: label,
        face: undefined,
        models: agents.models,
        onOpen: open,
      }}
      at={failedAt}
      actions={actions}
      under={
        <span className="inline-flex flex-wrap items-center gap-x-control-gap gap-y-tight-gap">
          <LimitMove agents={[agent]} control={agents} />
          <TryAgainPress onPress={() => agents.onRetry(agent.id, RETRY_LINE)} />
        </span>
      }
    >
      <QuietWords>{task?.name ?? label}</QuietWords>
    </FeedMessage>
  );
}

function LimitReachedCard({
  entry,
  limitReached,
  doors,
}: {
  entry: FeedAgentFailed<ListedAgent>;
  limitReached: FeedLimitReached<ListedAgent>;
  doors: CardDoors;
}): React.JSX.Element {
  const current = useCurrentCard(entry.key);
  const title = usageLimitTitle({ agent: limitReached.limit, resetsAt: null });
  const provider = providerOf(entry.agent.model);
  usePlaceName(entry.key, title);
  const [first, ...rest] = limitReached.agents;

  return (
    <FeedCard
      place={title}
      glyph={provider === undefined ? undefined : <HarnessMark provider={provider} />}
      unread={entry.unread}
      current={current}
      actions={
        first === undefined || rest.length === 0 ? undefined : (
          <LimitMove agents={[first, ...rest]} control={doors.agents} all />
        )
      }
    >
      {limitReached.agents.map((agent) => (
        <LimitedAgentMessage
          key={agent.id}
          agent={agent}
          failedAt={agent.settledAt ?? entry.failedAt}
          doors={doors}
          entry={entry}
        />
      ))}
    </FeedCard>
  );
}

function AgentFailedCard({
  entry,
  doors,
}: {
  entry: FeedAgentFailed<ListedAgent>;
  doors: CardDoors;
}): React.JSX.Element {
  const { tasks, agents, acts } = doors;
  const { agent } = entry;
  const current = useCurrentCard(entry.key);
  const task = useNamedTask(agent.taskId ?? undefined, tasks.typedNames);
  const label = agentName(agent, agents.models);
  usePlaceName(entry.key, task?.name ?? label);

  const open = () => {
    readEntry(entry, acts);

    if (agent.taskId === null) tasks.agentView.onOpen(agent.id);
    else tasks.onShowAgent(agent.taskId, agent.id);
  };

  const failedActions = useMessageActions({
    words: "",
    link:
      agent.taskId === null
        ? { kind: LINK_DESTINATION.AGENT, agentId: agent.id }
        : { kind: LINK_DESTINATION.AGENT, taskId: agent.taskId, agentId: agent.id },
    onMarkUnread: () => acts.markAgent({ agentId: agent.id, readMark: READ_MARK.UNREAD }),
  });

  return (
    <FeedCard
      place={task?.name ?? label}
      glyph={
        <PlaceMark
          entity={
            task === undefined
              ? { kind: ENTITY_KIND.AGENT, agentId: agent.id }
              : { kind: ENTITY_KIND.PLAN, taskId: task.id }
          }
          name={task?.name ?? label}
        />
      }
      onOpenPlace={open}
      unread={entry.unread}
      current={current}
    >
      <FeedMessage
        messageId={agent.id}
        writer={{
          kind: FEED_WRITER.AGENT,
          subject: listedSubject(agent, agents.models, tasks.me),
          name: label,
          face: undefined,
          models: agents.models,
          onOpen: open,
        }}
        at={entry.failedAt}
        actions={failedActions}
      >
        <QuietWords>{FEED_WORDS.AGENT_FAILED}</QuietWords>
      </FeedMessage>
    </FeedCard>
  );
}

function entryHolding(
  entries: readonly FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>[],
  itemId: string,
): FeedEntry<InboxAnyHolder, InboxRow, ListedAgent> | undefined {
  return entries.find(
    (entry) =>
      (entry.kind === FEED_ENTRY.TASK_THREAD && entry.item.id === itemId) ||
      (entry.kind === FEED_ENTRY.MANAGER_THREAD &&
        entry.asks.some(({ item }) => item.id === itemId)),
  );
}

function RankedWhyPart({ children }: { children: ReactNode }): ReactNode {
  return children === null || children === undefined ? null : (
    <div className="ps-channel-text pb-ui-4">{children}</div>
  );
}

function ReplyBoxPart({ children }: { children: ReactNode }): ReactNode {
  return children === null || children === undefined ? null : (
    <div data-place-part="box">{children}</div>
  );
}

export function FeedEntryCard({
  entry,
  whole,
  doors,
  near,
  ranked,
}: {
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;
  whole: ReadonlyMap<string, InboxItem>;
  doors: CardDoors;
  near: boolean;
  ranked?: FeedCardRanked | undefined;
}): React.JSX.Element {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return (
        <TaskThreadCard
          entry={entry}
          whole={whole.get(entry.item.id)}
          doors={doors}
          near={near}
          ranked={ranked}
        />
      );
    case FEED_ENTRY.MANAGER_THREAD:
      return <ManagerThreadCard entry={entry} doors={doors} near={near} ranked={ranked} />;
    case FEED_ENTRY.AGENT_FAILED:
      return entry.limitReached === undefined ? (
        <AgentFailedCard entry={entry} doors={doors} />
      ) : (
        <LimitReachedCard entry={entry} limitReached={entry.limitReached} doors={doors} />
      );
    default:
      return absurd(entry);
  }
}

export function InboxFocusCard({
  card,
  whole,
  doors,
}: {
  card: DeckCard<InboxAnyHolder, InboxRow>;
  whole: ReadonlyMap<string, InboxItem>;
  doors: CardDoors;
}): React.JSX.Element {
  return <FeedEntryCard entry={card} whole={whole} doors={doors} near />;
}

function inReach(element: HTMLElement | null): boolean {
  return element !== null && withinReach(element);
}

const REPLY_EDITOR = 'textarea, [contenteditable="true"]';

type ViewedEntries = ReadonlyMap<string, FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>>;

export function useEntryViewReads(
  root: RefObject<HTMLElement | null>,
  shown: boolean,
  entries: ViewedEntries,
  acts: FeedActs,
): FeedViewReads {
  return useFeedViewReads({
    root,
    shown,
    activityOf: (key) => entries.get(key)?.activityAt,
    onView: (key) => {
      const entry = entries.get(key);

      if (entry?.unread === true) readViewed(entry, acts);
    },
  });
}

export function ViewedCard({
  viewKey,
  children,
}: {
  viewKey: string;
  children: ReactNode;
}): React.JSX.Element {
  const viewed = useViewedCard(viewKey);

  return (
    <div ref={viewed} data-place-key={viewKey}>
      {children}
    </div>
  );
}

const FeedSlot = memo(function FeedSlot({
  entry,
  whole,
  doors,
}: {
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;
  whole: ReadonlyMap<string, InboxItem>;
  doors: CardDoors;
}): React.JSX.Element {
  return (
    <ViewedCard viewKey={entry.key}>
      <FeedEntryCard entry={entry} whole={whole} doors={doors} near />
    </ViewedCard>
  );
});

function OlderReach({ onNear }: { onNear: (near: boolean) => void }): React.JSX.Element {
  const [place, { near }] = useNearView();

  useEffect(() => {
    onNear(near);
  }, [near, onNear]);

  return <div ref={place} className="inbox-feed-older-reach" aria-hidden />;
}

export function HandledOlderReach({
  readerId,
  workspaceId,
  shown,
}: {
  readerId: string | undefined;
  workspaceId: string | undefined;
  shown: boolean;
}): React.JSX.Element {
  const older = useInboxOlderPages(readerId, workspaceId, shown);

  return (
    <>
      <OlderReach key={older.landed} onNear={older.onAtEnd} />
      {older.onRetry === undefined ? null : (
        <ReplayUnmask>
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.INBOX_READ)}
            onRetry={older.onRetry}
            placement={ERROR_STATE_PLACEMENT.ROWS}
          >
            {FEED_WORDS.HANDLED_NOT_READ}
          </ErrorState>
        </ReplayUnmask>
      )}
    </>
  );
}

function FeedCards({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="inbox-feed-cards flex min-w-0 flex-col gap-block-gap">{children}</div>;
}

interface FeedRunPlace {
  readonly scroller: RefObject<HTMLElement | null>;
  readonly shiftedBy: RefObject<HTMLDivElement | null>;
  readonly runs: VirtualRuns;
  readonly measured: Map<FeedSection, VirtualRowMeasurements>;
}

function FeedRun({
  section,
  entries,
  place,
  slot,
}: {
  section: FeedSection;
  entries: readonly FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>[];
  place: FeedRunPlace;
  slot: (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => React.JSX.Element;
}): React.JSX.Element {
  const keys = useMemo(() => entries.map((entry) => entry.key), [entries]);
  const run = useRef<VirtualRowsHandle>(null);
  const { runs, measured } = place;
  useLayoutEffect(() => runs.hold(run), [runs]);

  return (
    <VirtualRows
      scroller={place.scroller}
      shiftedBy={place.shiftedBy}
      keys={keys}
      estimate={section === FEED_SECTION.HANDLED ? FEED_ROW_ESTIMATE_PX : FEED_CARD_ESTIMATE_PX}
      gap={FEED_CARD_GAP_PX}
      holdsFocus
      className="inbox-feed-cards min-w-0"
      handle={run}
      measurements={measured.get(section)}
      onMeasurements={(rows) => measured.set(section, rows)}
    >
      {(index) => {
        const entry = entries[index];

        return entry === undefined ? null : slot(entry);
      }}
    </VirtualRows>
  );
}

function sectionHolding<Entry extends { readonly key: string }>(
  laidOut: FeedLaidOut<Entry>,
  key: string,
): FeedSection | undefined {
  const sections = [
    [FEED_SECTION.NEEDS_YOU, laidOut.needsYou],
    [FEED_SECTION.NEW, laidOut.fresh],
    [FEED_SECTION.EARLIER, laidOut.earlier],
    [FEED_SECTION.HANDLED, laidOut.handled],
  ] as const;

  return sections.find(([, entries]) => entries.some((entry) => entry.key === key))?.[0];
}

function sectionCount(entries: readonly unknown[]): { value: number } | undefined {
  return entries.length === 0 ? undefined : { value: entries.length };
}

function InboxSections({
  laidOut,
  folds,
  sections,
  place,
  slot,
}: {
  place: FeedRunPlace;
  laidOut: FeedLaidOut<FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>>;
  folds: CardFolds;
  sections: {
    readonly open: FeedSectionsOpen;
    readonly onOpenChange: (section: FeedSection, open: boolean) => void;
  };
  slot: (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => React.JSX.Element;
}): React.JSX.Element {
  const { needsYou, needing, fresh, earlier } = laidOut;

  const inPlace = useMemo(() => ({ folds, openAtFirst: true }), [folds]);
  const handledPlace = useMemo(() => ({ folds, openAtFirst: false }), [folds]);

  const foldOf = (section: FeedSection) => ({
    open: sections.open[section],
    onOpenChange: (open: boolean) => sections.onOpenChange(section, open),
  });

  const shownIn = (
    section: FeedSection,
    entries: readonly FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>[],
  ) => (sections.open[section] ? entries : []);

  const cardsIn = (
    section: FeedSection,
    entries: readonly FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>[],
  ) => (
    <ReplayMask>
      <GroupSectionBody>
        <FeedRun section={section} entries={shownIn(section, entries)} place={place} slot={slot} />
      </GroupSectionBody>
    </ReplayMask>
  );

  return (
    <CardFoldsContext.Provider value={inPlace}>
      <div
        ref={place.shiftedBy}
        className="inbox-feed-sections flex min-w-0 flex-col gap-section-gap"
      >
        <ReplayUnmask>
          <GroupHeader
            look={GROUP_LOOK.SECTION}
            label={FEED_WORDS.NEEDS_YOUR_CALL}
            count={needing === 0 ? undefined : { value: needing }}
            fold={foldOf(FEED_SECTION.NEEDS_YOU)}
          >
            {needsYou.length === 0 ? (
              <GroupSectionBody>
                <QuietWords>{INBOX_FEED_EMPTY.CAUGHT_UP_LINE}</QuietWords>
              </GroupSectionBody>
            ) : (
              cardsIn(FEED_SECTION.NEEDS_YOU, needsYou)
            )}
          </GroupHeader>
        </ReplayUnmask>
        {fresh.length === 0 ? null : (
          <ReplayUnmask>
            <GroupHeader
              look={GROUP_LOOK.SECTION}
              label={FEED_WORDS.NEEDS_YOUR_LOOK}
              count={sectionCount(fresh)}
              fold={foldOf(FEED_SECTION.NEW)}
            >
              {cardsIn(FEED_SECTION.NEW, fresh)}
            </GroupHeader>
          </ReplayUnmask>
        )}
        {earlier.length === 0 ? null : (
          <ReplayUnmask>
            <GroupHeader
              look={GROUP_LOOK.SECTION}
              label={FEED_WORDS.EARLIER}
              count={sectionCount(earlier)}
              fold={foldOf(FEED_SECTION.EARLIER)}
            >
              {cardsIn(FEED_SECTION.EARLIER, earlier)}
            </GroupHeader>
          </ReplayUnmask>
        )}
        {laidOut.handled.length === 0 ? null : (
          <ReplayUnmask>
            <GroupHeader
              look={GROUP_LOOK.SECTION}
              label={FEED_WORDS.HANDLED}
              count={sectionCount(laidOut.handled)}
              fold={foldOf(FEED_SECTION.HANDLED)}
            >
              <CardFoldsContext.Provider value={handledPlace}>
                {cardsIn(FEED_SECTION.HANDLED, laidOut.handled)}
              </CardFoldsContext.Provider>
            </GroupHeader>
          </ReplayUnmask>
        )}
      </div>
    </CardFoldsContext.Provider>
  );
}

export function useCardDoors({
  tasks,
  agents,
  marks,
  onViewThread,
}: Pick<CardDoors, "tasks" | "agents" | "onViewThread"> & {
  marks: InboxReadMarks;
}): CardDoors {
  const acts = useFeedActs(marks);
  const resolve = useInboxResolver();

  return useMemo(
    () => ({ tasks, agents, acts, resolve, onViewThread }),
    [tasks, agents, acts, resolve, onViewThread],
  );
}

export function InboxFeedSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={FEED_WORDS.READING}>
      <FeedCards>
        {FEED_SKELETON_CARDS.map((card, at) => (
          <FeedCardSkeleton key={at} place={card.place}>
            {card.messages.map((lines, line) => (
              <ChannelMessage
                key={line}
                avatar={
                  <Skeleton kind={SKELETON_KIND.CIRCLE} width="var(--spacing-channel-avatar)" />
                }
                name={<Skeleton width={SKELETON_NAME} />}
                at={<Skeleton width={SKELETON_TIME} />}
              >
                {lines.map((width) => (
                  <Skeleton key={width} width={width} />
                ))}
              </ChannelMessage>
            ))}
          </FeedCardSkeleton>
        ))}
      </FeedCards>
    </SkeletonRegion>
  );
}

const TRIAGE_WORDS = {
  GROUP: "Inbox",
  NEXT: "Next card",
  PREVIOUS: "Previous card",
  RESOLVE: "Resolve and go to next",
  TOGGLE_READ: APP_SHORTCUTS[APP_COMMAND.TOGGLE_READ].label,
  REPLY: "Reply in the card",
  SHOW: "Show shortcuts",
} as const;

const TRIAGE_KEYS: readonly SheetGroup[] = [
  {
    title: TRIAGE_WORDS.GROUP,
    keys: [
      { label: TRIAGE_WORDS.NEXT, chord: APP_SHORTCUTS[APP_COMMAND.NEXT_INBOX_ITEM].chord },
      { label: TRIAGE_WORDS.PREVIOUS, chord: APP_SHORTCUTS[APP_COMMAND.PREVIOUS_INBOX_ITEM].chord },
      { label: TRIAGE_WORDS.RESOLVE, chord: APP_SHORTCUTS[APP_COMMAND.RESOLVE].chord },
      { label: TRIAGE_WORDS.TOGGLE_READ, chord: APP_SHORTCUTS[APP_COMMAND.TOGGLE_READ].chord },
      { label: TRIAGE_WORDS.REPLY, chord: APP_SHORTCUTS[APP_COMMAND.REPLY_TO_SELECTION].chord },
      { label: TRIAGE_WORDS.SHOW, chord: APP_SHORTCUTS[APP_COMMAND.INBOX_SHORTCUTS].chord },
    ],
  },
];

const STOOD_ON_INSET = 12;

function laidKeysOf(order: readonly string[], laid: FeedLaid): readonly string[] {
  const inSection = (section: string) => order.filter((key) => laid.sections.get(key) === section);

  return [
    ...inSection(FEED_SECTION.NEEDS_YOU),
    ...inSection(FEED_SECTION.NEW),
    ...inSection(FEED_SECTION.EARLIER),
  ];
}

interface CurrentCard {
  readonly key: () => string | undefined;
  readonly subscribe: (heard: () => void) => () => void;
  readonly holds: () => boolean;
}

const NO_CURRENT_CARD: CurrentCard = {
  key: () => undefined,
  subscribe: () => () => undefined,
  holds: () => false,
};

const CurrentCardContext = createContext<CurrentCard>(NO_CURRENT_CARD);

const KeysAsideContext = createContext(false);

const NO_FRESH: ReadonlyMap<string, FeedFresh> = new Map();

const FreshRepliesContext = createContext<ReadonlyMap<string, FeedFresh>>(NO_FRESH);

function useFreshReplies(key: string): FeedFresh | undefined {
  return useContext(FreshRepliesContext).get(key);
}

type PlaceNamed = (key: string, name: string | undefined) => void;

const PlaceNamesContext = createContext<PlaceNamed | undefined>(undefined);

function usePlaceNameOf(
  names: Store<ReadonlyMap<string, string>>,
  key: string | undefined,
): string | undefined {
  return useSelector(names, (held) => (key === undefined ? undefined : held.get(key)));
}

function usePlaceName(key: string, name: string): void {
  const named = useContext(PlaceNamesContext);

  useEffect(() => {
    named?.(key, name);

    return () => named?.(key, undefined);
  }, [named, key, name]);
}

function useCurrentCard(key: string): boolean {
  const current = useContext(CurrentCardContext);

  return useSyncExternalStore(current.subscribe, () => current.key() === key);
}

function CardOptionKeys({
  current,
  children,
}: {
  current: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const { holds } = useContext(CurrentCardContext);
  const aside = useContext(KeysAsideContext);

  return (
    <OptionKeysContext.Provider value={current && !aside ? holds : undefined}>
      {children}
    </OptionKeysContext.Provider>
  );
}

function useCurrentCardStore(
  currentKey: string | undefined,
  frame: React.RefObject<HTMLDivElement | null>,
): CurrentCard {
  const held = useRef(currentKey);
  const heard = useRef(new Set<() => void>());

  const store = useMemo<CurrentCard>(
    () => ({
      key: () => held.current,
      subscribe: (listener) => {
        heard.current.add(listener);

        return () => heard.current.delete(listener);
      },
      holds: () =>
        frame.current !== null &&
        frame.current.closest("[hidden]") === null &&
        feedHoldsKeys(frame.current),
    }),
    [frame],
  );

  useLayoutEffect(() => {
    held.current = currentKey;

    for (const listener of heard.current) listener();
  }, [currentKey]);

  return store;
}

function feedHoldsKeys(frame: HTMLElement | null): boolean {
  const focused = document.activeElement;

  return focused === null || focused === document.body || (frame?.contains(focused) ?? false);
}

function wordsSelected(): boolean {
  const selection = window.getSelection();

  return selection !== null && !selection.isCollapsed;
}

function useHeldDrawn(
  from: KeptPlace | undefined,
  lines: RefObject<HTMLElement | null>,
  runs: VirtualRuns,
): KeptPlace | undefined {
  const [drawn, setDrawn] = useState<KeptPlace | undefined>(undefined);
  const opened = useRef(false);

  useLayoutEffect(() => {
    const key = from?.held?.key;
    const opening = !opened.current;
    opened.current ||= from !== undefined;

    if (opening || key === undefined || cardElement(lines.current, key) !== undefined) {
      setDrawn(from);

      return;
    }

    if (!runs.bringIn(key, () => setDrawn(from))) setDrawn(from);
  }, [from, lines, runs]);

  return drawn;
}

function cardElement(lines: HTMLElement | null, key: string): HTMLElement | undefined {
  return [...(lines?.querySelectorAll<HTMLElement>("[data-place-key]") ?? [])].find(
    (each) => each.dataset.placeKey === key,
  );
}

function unreadEntry(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  acts: FeedActs,
): void {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      void acts.marks.onMark(entry.item, true, { quiet: true });

      return;
    case FEED_ENTRY.MANAGER_THREAD: {
      const latest = entry.thread.replies.at(-1) ?? entry.thread.root;
      acts.markAgent({
        agentId: entry.thread.agentId,
        readMark: READ_MARK.UNREAD,
        thread: entry.thread.rootId,
        unreadFrom: { messageId: latest.id, sentAt: latest.createdAt },
      });

      return;
    }

    case FEED_ENTRY.AGENT_FAILED:
      return;
    default:
      absurd(entry);
  }
}

interface FeedTriage {
  readonly current: CurrentCard;
  readonly sheet: boolean;
  readonly onHideSheet: () => void;
}

function useFeedTriage({
  readerId,
  cards,
  lines,
  frame,
  shown,
  acts,
  resolve,
  viewReads,
  folds,
  onFeedKeys,
  laying,
  runs,
}: {
  readerId: string | undefined;
  runs: VirtualRuns;
  cards: readonly FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>[];
  lines: React.RefObject<HTMLDivElement | null>;
  frame: React.RefObject<HTMLDivElement | null>;
  shown: boolean;
  acts: FeedActs;
  resolve: InboxResolver;
  viewReads: FeedViewReads;
  folds: CardFolds;
  onFeedKeys: (() => void) | undefined;
  laying: unknown;
}): FeedTriage {
  const [stood, setStood] = useState<{ readonly key: string; readonly laying: unknown }>();
  const currentKey = stood !== undefined && stood.laying === laying ? stood.key : undefined;
  const [sheet, setSheet] = useState(false);
  const current = useCurrentCardStore(currentKey, frame);
  const at = currentKey === undefined ? -1 : cards.findIndex((entry) => entry.key === currentKey);
  const stoodOn = cards[at];

  const standOn = (key: string | undefined) => {
    setStood(key === undefined ? undefined : { key, laying });

    if (key === undefined) return;
    onFeedKeys?.();
    runs.bringIn(key, (row) => {
      const scroller = lines.current;

      if (scroller !== null) topWithin(scroller, row, STOOD_ON_INSET);
    });
  };

  const step = (by: 1 | -1) => {
    const next = at === -1 ? 0 : Math.min(Math.max(at + by, 0), cards.length - 1);
    standOn(cards[next]?.key);
  };

  const resolveStoodOn = (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => {
    settleEntry(entry, feedEntryMark(entry, readerId, Date.now())?.settle, acts, resolve);
    standOn((cards[at + 1] ?? cards[at - 1])?.key);
  };

  const toggleRead = (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => {
    if (entry.unread) {
      readEntry(entry, acts);

      return;
    }

    viewReads.keep(entry.key);
    unreadEntry(entry, acts);
  };

  const reply = (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => {
    const editor = () => {
      const field = cardElement(lines.current, entry.key)?.querySelector<HTMLElement>(REPLY_EDITOR);

      return field?.closest("[hidden]") === null ? field : undefined;
    };

    const drawnEditor = editor();

    if (drawnEditor !== undefined) {
      drawnEditor.focus();

      return;
    }

    folds.onChoose(entry.key, { open: true, asks: openAsksOf(feedEntryRead(entry).items) });
    const focusDrawn = () => requestAnimationFrame(() => editor()?.focus());

    if (cardElement(lines.current, entry.key) === undefined) runs.bringIn(entry.key, focusDrawn);
    else focusDrawn();
  };

  const visible = () => frame.current !== null && frame.current.closest("[hidden]") === null;
  const { holds } = current;
  const keys = shown && cards.length > 0;

  const held = (run: () => void) => () => {
    if (holds()) run();
  };

  const on = (run: (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => void) =>
    shown && stoodOn !== undefined ? held(() => run(stoodOn)) : undefined;

  useAppCommand(APP_COMMAND.NEXT_INBOX_ITEM, keys ? held(() => step(1)) : undefined, holds);
  useAppCommand(APP_COMMAND.PREVIOUS_INBOX_ITEM, keys ? held(() => step(-1)) : undefined, holds);
  useAppCommand(APP_COMMAND.RESOLVE, on(resolveStoodOn), holds);
  useAppCommand(APP_COMMAND.TOGGLE_READ, on(toggleRead), holds);
  useAppCommand(APP_COMMAND.REPLY_TO_SELECTION, on(reply), () => holds() && !wordsSelected());
  useAppCommand(
    APP_COMMAND.INBOX_SHORTCUTS,
    shown
      ? () => {
          if (visible()) setSheet(true);
        }
      : undefined,
    FOCUSED_OFFER,
  );

  return { current, sheet, onHideSheet: () => setSheet(false) };
}

export interface InboxFeedProps {
  tasks: TasksControl;
  agents: AgentsControl;
  groups: readonly InboxGroup<InboxAnyHolder>[];
  whole: ReadonlyMap<string, InboxItem>;
  marks: InboxReadMarks;
  reading: boolean;
  failed?: boolean | undefined;
  onRetry?: (() => void) | undefined;
  shown: boolean;
  managerId?: string | undefined;
  focus?: string | undefined;
  workspaceId?: string | undefined;
  head?: ReactNode;
  onViewThread?: ((viewed: ViewedThread) => void) | undefined;
  keysAside?: boolean | undefined;
  onFeedKeys?: (() => void) | undefined;
  findable?: boolean | undefined;
  pagesOlder?: boolean | undefined;
}

function itemFindWords(
  holder: InboxAnyHolder,
  item: InboxRow,
  whole: InboxItem | undefined,
): string {
  const { tail, openAsks } = item.digest;
  const thread = whole?.thread ?? [...openAsks, ...tail];

  return [holderName(holder), item.title, ...thread.map((each) => each.text)].join("\n");
}

export function feedFindRow(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  whole: ReadonlyMap<string, InboxItem>,
  models: AgentsControl["models"],
): FindRow {
  const words = (() => {
    switch (entry.kind) {
      case FEED_ENTRY.TASK_THREAD:
        return [itemFindWords(entry.holder, entry.item, whole.get(entry.item.id))];

      case FEED_ENTRY.MANAGER_THREAD: {
        const { root, replies, managerTitle } = entry.thread;

        return [
          managerTitle ?? "",
          feedEntryTitle(entry) ?? "",
          ...[root, ...replies].map((each) => each.text),
        ];
      }

      case FEED_ENTRY.AGENT_FAILED:
        return [agentName(entry.agent, models), FEED_WORDS.AGENT_FAILED];
      default:
        return absurd<readonly string[]>(entry);
    }
  })();

  return { key: entry.key, words: words.join("\n") };
}

export function feedFindRows(
  stream: RefObject<HTMLElement | null>,
  bringIn: (key: string) => boolean,
): FindRowsHandle {
  const slots = () => [
    ...(stream.current?.querySelectorAll<HTMLElement>(`[${VIRTUAL_ROW_KEY_ATTRIBUTE}]`) ?? []),
  ];

  const keyOf = (slot: HTMLElement) => slot.getAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE) ?? "";

  return {
    bringIn,
    rowElement: (key) => slots().find((slot) => keyOf(slot) === key),
    drawnKeys: () =>
      slots().flatMap((slot) => (slot.firstElementChild === null ? [] : [keyOf(slot)])),
  };
}

function openCards<Entry>(laidOut: FeedLaidOut<Entry>, open: FeedSectionsOpen): readonly Entry[] {
  return [
    ...(open[FEED_SECTION.NEEDS_YOU] ? laidOut.needsYou : []),
    ...(open[FEED_SECTION.NEW] ? laidOut.fresh : []),
    ...(open[FEED_SECTION.EARLIER] ? laidOut.earlier : []),
    ...(open[FEED_SECTION.HANDLED] ? laidOut.handled : []),
  ];
}

interface FeedLaying {
  readonly layings: number;
  readonly opened: KeptPlace | undefined;
  readonly newLines: NewLineHolds;
  readonly shownReplies: ShownHolds;
  readonly landedKeys: { current: readonly string[] | undefined };
}

const FEED_TOP: KeptPlace = { held: undefined, top: 0 };

function feedLaying(
  layings: number,
  session: FeedSession,
  focus: string | undefined,
  from: KeptPlace | undefined,
): FeedLaying {
  return {
    layings,
    opened: focus === undefined ? from : undefined,
    newLines: newLineHolds(),
    shownReplies: shownHolds(),
    landedKeys: {
      current:
        session.order === undefined ? undefined : laidKeysOf(session.order.keys, session.laid),
    },
  };
}

interface FeedSession {
  place: KeptPlace | undefined;
  order: FeedOrder | undefined;
  laid: FeedLaid;
  readonly seen: Map<string, number>;
  readonly measured: Map<FeedSection, VirtualRowMeasurements>;
}

const sessionsByReader = new Map<string | undefined, Map<string | undefined, FeedSession>>();

function holderSession(readerId: string | undefined, holderId: string | undefined): FeedSession {
  const byHolder = sessionsByReader.get(readerId) ?? new Map<string | undefined, FeedSession>();
  sessionsByReader.set(readerId, byHolder);
  const known = byHolder.get(holderId);

  if (known !== undefined) return known;

  const session: FeedSession = {
    place: undefined,
    order: undefined,
    laid: FEED_NOTHING_LAID,
    seen: new Map(),
    measured: new Map(),
  };

  byHolder.set(holderId, session);

  return session;
}

function keepSession(
  readerId: string | undefined,
  holderId: string | undefined,
  session: FeedSession,
): void {
  sessionsByReader.get(readerId)?.set(holderId, session);
}

function forgottenSession(session: FeedSession): FeedSession {
  return {
    place: undefined,
    order: undefined,
    laid: FEED_NOTHING_LAID,
    seen: new Map(),
    measured: session.measured,
  };
}

interface FeedOpening {
  readonly shown: boolean;
  readonly openings: number;
  readonly of: FeedSession;
  readonly session: FeedSession;
}

interface OpenedSession {
  readonly session: FeedSession;
  readonly openings: number;
}

function opening(shown: boolean, openings: number, stored: FeedSession): FeedOpening {
  return { shown, openings, of: stored, session: shown ? forgottenSession(stored) : stored };
}

function useOpenings(
  readerId: string | undefined,
  holderId: string | undefined,
  shown: boolean,
): OpenedSession {
  const stored = holderSession(readerId, holderId);
  const [opened, setOpened] = useState(() => opening(shown, 0, stored));

  if (shown !== opened.shown) {
    setOpened(opening(shown, shown ? opened.openings + 1 : opened.openings, stored));
  }

  const session = opened.of === stored ? opened.session : stored;

  useLayoutEffect(() => {
    keepSession(readerId, holderId, session);
  }, [readerId, holderId, session]);

  return { session, openings: opened.openings };
}

export function InboxFeed(props: InboxFeedProps): React.JSX.Element {
  const [layings, setLayings] = useState(0);
  const holderId = props.managerId ?? props.workspaceId;
  const { session, openings } = useOpenings(props.tasks.me, holderId, props.shown);

  const forget = useCallback(
    (laid: FeedLaid) => {
      session.order = undefined;
      session.laid = laid;
      session.place = undefined;
      session.seen.clear();
    },
    [session],
  );

  const bringUpToDate = useCallback(() => {
    forget(FEED_NOTHING_LAID);
    setLayings((count) => count + 1);
  }, [forget]);

  useInboxFeedAsked(props.managerId === undefined && props.shown ? bringUpToDate : undefined);

  return (
    <PlaceholderScope surfaces={INBOX_FEED_SURFACES}>
      <Fragment key={props.tasks.me}>
        <Fragment key={holderId}>
          <Fragment key={openings}>
            <InboxOpening {...props} layings={layings} session={session} />
          </Fragment>
        </Fragment>
      </Fragment>
    </PlaceholderScope>
  );
}

type OpenedFeedProps = InboxFeedProps & {
  session: FeedSession;
  layings: number;
};

function InboxOpening(props: OpenedFeedProps): React.JSX.Element {
  const [slot] = useState(inboxOpenSlot);

  return <OpenedFeed {...props} openSlot={slot} />;
}

function OpenedFeed({
  tasks,
  agents,
  groups,
  whole,
  marks,
  reading,
  failed: readFailed = false,
  onRetry,
  managerId,
  workspaceId,
  focus,
  head,
  onViewThread,
  shown,
  keysAside = false,
  onFeedKeys,
  findable = true,
  pagesOlder = false,
  session,
  layings,
  openSlot,
}: OpenedFeedProps & { openSlot: InboxOpenSlot }): React.JSX.Element {
  const now = useMinute();
  const readerId = tasks.me;

  const [laying, setLaying] = useState(() => feedLaying(layings, session, focus, session.place));

  if (laying.layings !== layings) {
    setLaying(feedLaying(layings, session, focus, { ...FEED_TOP, ...session.place }));
  }

  const {
    threads,
    pending: threadsPending,
    older: olderThreads,
    olderFailed,
    fromDevice: threadsFromDevice,
    heldSome: threadsHeldSome,
    heldNewest: threadsHeldNewest,
  } = useFeedThreads(readerId, workspaceId);

  useMessagesOpenSpan({
    shown,
    subject: readerId ?? "",
    kind: SURFACE_KIND.THREADS,
    switched: threadsFromDevice,
    heldSome: threadsHeldSome,
    heldNewest: threadsHeldNewest,
    rows: threads.length,
  });

  const allFailed = useFailedAgents();
  const acts = useFeedActs(marks);

  const failed = useMemo(
    () =>
      workspaceId === undefined
        ? allFailed
        : allFailed.filter((agent) => agent.workspaceId === workspaceId),
    [allFailed, workspaceId],
  );

  const entries = useMemo(
    () =>
      limitGroupedEntries(
        inboxFeedEntries({ groups, threads, agents: failed, readerId, now, managerId }),
      ),
    [groups, threads, failed, readerId, now, managerId],
  );

  const landed = !reading && !threadsPending;
  const ordered = useMemo(() => feedOrder(session.order, entries), [entries, session, laying]);

  const focusKey = focus === undefined ? undefined : entryHolding(ordered.entries, focus)?.key;

  const laidOut = useMemo(
    () =>
      feedLay(ordered.entries, session.laid, focusKey, (entry) =>
        feedEntryHandled(entry, readerId, now),
      ),
    [ordered, session, focusKey, readerId, now],
  );

  useLayoutEffect(() => {
    if (!landed) return;
    session.order = ordered.order;
    session.laid = laidOut.laid;
  });

  const [sectionsOpen, setSectionsOpen] = useState(FEED_SECTIONS_OPEN_AT_FIRST);

  const [revealed, setRevealed] = useState<{ key: string | undefined; laying: FeedLaying }>(() => ({
    key: undefined,
    laying,
  }));

  if (revealed.key !== focusKey || revealed.laying !== laying) {
    setRevealed({ key: focusKey, laying });
    const holding = focusKey === undefined ? undefined : sectionHolding(laidOut, focusKey);

    if (holding !== undefined && !sectionsOpen[holding]) {
      setSectionsOpen((held) => ({ ...held, [holding]: true }));
    }
  }

  const openSection = useCallback(
    (section: FeedSection, open: boolean) =>
      setSectionsOpen((held) => ({ ...held, [section]: open })),
    [],
  );

  const handledOpen = pagesOlder && sectionsOpen[FEED_SECTION.HANDLED];
  const handledReachable = handledOpen || (pagesOlder && laidOut.handled.length === 0);
  const [olderReached, setOlderReached] = useState(false);

  if (landed && handledReachable && shown && !olderReached) setOlderReached(true);

  const pagingOlder = olderReached && shown;
  const inboxOlder = useInboxOlderPages(readerId, workspaceId, pagingOlder);

  const cards = useMemo(() => openCards(laidOut, sectionsOpen), [laidOut, sectionsOpen]);

  const opened = landed && focusKey === undefined ? laying.opened : undefined;
  const waiting = !landed && ordered.entries.length === 0;

  useInboxOpenSpan({
    slot: openSlot,
    shown,
    landed,
    waiting,
    rows: cards.length,
    subject: managerId ?? workspaceId ?? readerId ?? "",
  });

  const resolve = useInboxResolver();
  const [folds] = useState(cardFolds);

  const doors: CardDoors = useMemo(
    () => ({ tasks, agents, acts, resolve, onViewThread }),
    [tasks, agents, acts, resolve, onViewThread],
  );

  const stream = useRef<HTMLDivElement>(null);
  const sectionsBox = useRef<HTMLDivElement>(null);
  const runs = useVirtualRuns();
  const from = useHeldDrawn(opened, stream, runs);
  usePlaceKept(stream, KEPT_SCROLL.INBOX_FEED, managerId ?? workspaceId);

  const byKey = useMemo(
    () => new Map(ordered.entries.map((entry) => [entry.key, entry] as const)),
    [ordered.entries],
  );

  const [earlierOpened] = useState(() => new Set<string>());
  const finding = useFindOpen();
  const laidOutNow = useRef(laidOut);
  laidOutNow.current = laidOut;
  const sectionsOpenNow = useRef(sectionsOpen);
  sectionsOpenNow.current = sectionsOpen;
  const bringing = useRef<string | undefined>(undefined);

  const [findHandle] = useState(() => ({
    current: feedFindRows(stream, (key) => {
      const section = sectionHolding(laidOutNow.current, key);

      if (section === undefined || sectionsOpenNow.current[section]) return runs.bringIn(key);
      bringing.current = key;
      openSection(section, true);

      return true;
    }),
  }));

  const findRows = useMemo(
    () =>
      finding && findable
        ? openCards(laidOut, ALL_SECTIONS_OPEN).map((entry) =>
            feedFindRow(entry, whole, agents.models),
          )
        : NO_FIND_ROWS,
    [finding, findable, laidOut, whole, agents.models],
  );

  useVirtualFind({ root: stream, rows: findRows, handle: findHandle, findable });

  useLayoutEffect(() => {
    const key = bringing.current;

    if (key === undefined) return;
    bringing.current = undefined;
    runs.bringIn(key);
  }, [sectionsOpen, runs]);

  const viewReads = useEntryViewReads(stream, shown, byKey, acts);

  const fresh = useMemo(
    () =>
      new Map(
        cards.flatMap((entry) => {
          const landed = feedFresh(entry, laidOut.laid, readerId);

          return landed === undefined ? [] : [[entry.key, landed] as const];
        }),
      ),
    [cards, laidOut, readerId],
  );

  const [seenTick, setSeenTick] = useState(0);

  const changed = useMemo(
    () =>
      cards.flatMap((entry) => {
        const seenAt = session.seen.get(entry.key) ?? Number.NEGATIVE_INFINITY;

        return fresh.has(entry.key) && entry.activityAt > seenAt ? [entry.key] : [];
      }),
    [cards, fresh, session, seenTick, laying],
  );

  const onSeen = useCallback(
    (key: string) => {
      const at = byKey.get(key)?.activityAt;

      if (at === undefined) return;
      session.seen.set(key, at);
      setSeenTick((tick) => tick + 1);
    },
    [byKey, session],
  );

  const [placeNames] = useState(() => new Store<ReadonlyMap<string, string>>(new Map()));

  const placeNamed: PlaceNamed = useCallback(
    (key, name) =>
      placeNames.setState((was) => {
        if (was.get(key) === name) return was;
        const next = new Map(was);

        if (name === undefined) next.delete(key);
        else next.set(key, name);

        return next;
      }),
    [placeNames],
  );

  const cardKeys = useMemo(() => cards.map((entry) => entry.key), [cards]);
  const around = useChangedAround({ scroller: stream, changed, order: cardKeys, onSeen });
  const { below } = around;
  const belowName = usePlaceNameOf(placeNames, below[0]);

  const repliesTo = (keys: readonly string[]): number =>
    keys.reduce((sum, key) => sum + (fresh.get(key)?.count ?? 0), 0);

  const moreIn = (keys: readonly string[]): boolean =>
    keys.some((key) => fresh.get(key)?.more === true);

  const showChanged = (key: string | undefined) => {
    if (key === undefined) return;
    runs.bringIn(key, () => around.onShow(key));
  };

  const feedFrame = useRef<HTMLDivElement>(null);
  const centering = useRef(false);
  const { landedKeys } = laying;
  const focused = useRef<string | undefined>(undefined);
  const countedKeys = landed ? cardKeys : (landedKeys.current ?? cardKeys);

  useLayoutEffect(() => {
    if (landed) landedKeys.current = cardKeys;
  });

  const narrowing = useMemo(() => ({ sectionsOpen, laying }), [sectionsOpen, laying]);

  const newAbove = useNewAbove({
    scroller: stream,
    keys: countedKeys,
    narrowing,
    holding: centering,
    anchor: SCROLL_ANCHOR.HELD,
    keeping: {
      from,
      onKeep: (place) => {
        if (landed) session.place = place;
      },
    },
  });

  const triage = useFeedTriage({
    readerId,
    cards,
    lines: stream,
    frame: feedFrame,
    shown,
    acts,
    resolve,
    viewReads,
    folds,
    onFeedKeys,
    laying,
    runs,
  });

  useLayoutEffect(() => {
    const lines = stream.current;
    const ear = feedFrame.current;
    const content = lines?.firstElementChild;

    if (
      !landed ||
      focusKey === undefined ||
      focused.current === focusKey ||
      lines === null ||
      ear === null ||
      content === null ||
      content === undefined
    ) {
      return undefined;
    }

    const center = () => {
      const card = [...lines.querySelectorAll<HTMLElement>("[data-place-key]")].find(
        (each) => each.dataset.placeKey === focusKey,
      );

      if (card === undefined) {
        runs.bringIn(focusKey);

        return;
      }

      focused.current = focusKey;
      centerWithin(lines, card);
    };

    centering.current = true;
    center();
    const heard = new ResizeObserver(center);
    heard.observe(content, { box: "border-box" });

    const letGo = () => {
      centering.current = false;
      heard.disconnect();

      for (const kind of READER_SCROLLS) ear.removeEventListener(kind, letGo);
    };

    for (const kind of READER_SCROLLS) ear.addEventListener(kind, letGo, { passive: true });

    return letGo;
  }, [landed, focusKey]);

  const pagingThreads = olderThreads !== undefined && !olderFailed;
  const { onAtEnd: olderItemsAtEnd } = inboxOlder;

  const olderNear = useCallback(
    (near: boolean) => {
      if (near && pagingThreads) olderThreads?.();
      olderItemsAtEnd(near && handledReachable);
    },
    [pagingThreads, olderThreads, olderItemsAtEnd, handledReachable],
  );

  const olderReach =
    landed && (pagingThreads || pagingOlder) ? (
      <OlderReach key={inboxOlder.landed} onNear={olderNear} />
    ) : null;

  const slot = (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => (
    <FeedSlot entry={entry} whole={whole} doors={doors} />
  );

  const runPlace: FeedRunPlace = {
    scroller: stream,
    shiftedBy: sectionsBox,
    runs,
    measured: session.measured,
  };

  return (
    <div className="inbox-feed flex min-h-0 min-w-0 flex-1 flex-col" data-inbox-feed="">
      {head}
      <div ref={feedFrame} className="inbox-feed-frame relative flex min-h-0 flex-1 flex-col">
        <NewItemsPill
          toward={NEW_ITEMS_TOWARD.UP}
          count={repliesTo(around.above) + newAbove.count}
          more={moreIn(around.above)}
          onShow={newAbove.onShow}
        />
        {below[0] === undefined ? null : (
          <NewItemsPill
            toward={NEW_ITEMS_TOWARD.DOWN}
            count={repliesTo(below)}
            more={moreIn(below)}
            subject={belowName}
            onShow={() => showChanged(below[0])}
          />
        )}
        <KeysSheet
          open={triage.sheet}
          groups={TRIAGE_KEYS}
          closer={APP_SHORTCUTS[APP_COMMAND.INBOX_SHORTCUTS].chord}
          onDismiss={triage.onHideSheet}
        />
        <div ref={stream} className="inbox-feed-stream min-h-0 flex-1 overflow-y-auto">
          <div
            className={`mx-auto flex min-h-full w-full max-w-page-measure flex-col px-list-inset pt-section-gap pb-list-inset`}
          >
            {readFailed ? (
              <ReplayUnmask>
                <ErrorState
                  failure={unreadShown(FAILURE_SURFACE.INBOX_READ)}
                  onRetry={onRetry}
                  placement={ERROR_STATE_PLACEMENT.ROWS}
                >
                  {INBOX_NOT_READ}
                </ErrorState>
              </ReplayUnmask>
            ) : null}
            {waiting && !readFailed ? (
              <InboxFeedSkeleton />
            ) : ordered.entries.length === 0 ? (
              readFailed ? null : (
                <>
                  <InboxEmpty />
                  {olderReach}
                </>
              )
            ) : (
              <FeedViewReadsProvider value={viewReads}>
                <NewLinesContext.Provider value={laying.newLines}>
                  <ShownRepliesContext.Provider value={laying.shownReplies}>
                    <EarlierOpenContext.Provider value={earlierOpened}>
                      <CurrentCardContext.Provider value={triage.current}>
                        <KeysAsideContext.Provider value={keysAside}>
                          <FreshRepliesContext.Provider value={fresh}>
                            <PlaceNamesContext.Provider value={placeNamed}>
                              <InboxSections
                                laidOut={laidOut}
                                folds={folds}
                                sections={{ open: sectionsOpen, onOpenChange: openSection }}
                                place={runPlace}
                                slot={slot}
                              />
                              {olderReach}
                            </PlaceNamesContext.Provider>
                          </FreshRepliesContext.Provider>
                        </KeysAsideContext.Provider>
                      </CurrentCardContext.Provider>
                    </EarlierOpenContext.Provider>
                  </ShownRepliesContext.Provider>
                </NewLinesContext.Provider>
              </FeedViewReadsProvider>
            )}
            {inboxOlder.onRetry === undefined ? null : (
              <ReplayUnmask>
                <ErrorState
                  failure={unreadShown(FAILURE_SURFACE.INBOX_READ)}
                  onRetry={inboxOlder.onRetry}
                  placement={ERROR_STATE_PLACEMENT.ROWS}
                >
                  {FEED_WORDS.HANDLED_NOT_READ}
                </ErrorState>
              </ReplayUnmask>
            )}
            {olderFailed && olderThreads !== undefined ? (
              <ReplayUnmask>
                <ErrorState
                  failure={unreadShown(FAILURE_SURFACE.INBOX_READ)}
                  onRetry={olderThreads}
                  placement={ERROR_STATE_PLACEMENT.ROWS}
                >
                  {FEED_WORDS.OLDER_NOT_READ}
                </ErrorState>
              </ReplayUnmask>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export interface ManagerListing {
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly whole: ReadonlyMap<string, InboxItem>;
  readonly marks: InboxReadMarks;
}

export function useManagerListing({
  board,
  holder,
  workspaceId,
  readerId,
}: {
  board: HeldTaskInboxControl["board"];
  holder: InboxAnyHolder;
  workspaceId: string;
  readerId: string | undefined;
}): ManagerListing {
  const { open, settled } = board;
  const marks = useInboxReadMarks({ workspaceId, readerId });
  const groups = useManagerFeedGroups(holder, open, settled);

  const whole = useMemo(
    () => new Map([...open, ...settled].map((item) => [item.id, item])),
    [open, settled],
  );

  return { groups, whole, marks };
}

export function ManagerInboxFeed({
  tasks,
  agents,
  inbox,
  holder,
  managerId,
  workspaceId,
  shown,
  focus,
  keysAside,
  onFeedKeys,
  head,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  focus?: string | undefined;
  keysAside: boolean;
  onFeedKeys: () => void;
  head?: ReactNode;
  inbox: Pick<HeldTaskInboxControl, "board" | "reading" | "failed" | "onRetry">;
  holder: InboxAnyHolder;
  managerId: string;
  workspaceId: string;
  shown: boolean;
}): React.JSX.Element {
  const { groups, whole, marks } = useManagerListing({
    board: inbox.board,
    holder,
    workspaceId,
    readerId: tasks.me,
  });

  return (
    <InboxFeed
      tasks={tasks}
      agents={agents}
      groups={groups}
      whole={whole}
      marks={marks}
      reading={inbox.reading}
      failed={inbox.failed}
      onRetry={inbox.onRetry}
      shown={shown}
      managerId={managerId}
      focus={focus}
      keysAside={keysAside}
      onFeedKeys={onFeedKeys}
      head={head}
    />
  );
}

const NO_FAILED_AGENTS: readonly ListedAgent[] = [];

export function PinnedThreadCards({
  tasks,
  agents,
  inbox,
  holder,
  managerId,
  workspaceId,
  threads,
  scroller,
  shown,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  inbox: Pick<HeldTaskInboxControl, "board">;
  holder: InboxAnyHolder;
  managerId: string;
  workspaceId: string;
  threads: readonly ManagerThreadView[];
  scroller: RefObject<HTMLElement | null>;
  shown: boolean;
}): React.JSX.Element {
  const readerId = tasks.me;
  const now = useMinute();
  const marks = useInboxReadMarks({ workspaceId, readerId });
  const acts = useFeedActs(marks);
  const resolve = useInboxResolver();
  const pin = useChatPin(managerId);
  const groups = useManagerFeedGroups(holder, inbox.board.open, inbox.board.settled);

  const entries = useMemo(
    () =>
      inboxFeedEntries({
        groups,
        threads,
        agents: NO_FAILED_AGENTS,
        readerId,
        now,
        managerId,
      }).filter((entry) => entry.kind === FEED_ENTRY.MANAGER_THREAD),
    [groups, threads, readerId, now, managerId],
  );

  const byKey = useMemo(
    () => new Map(entries.map((entry) => [entry.key, entry] as const)),
    [entries],
  );

  const viewReads = useEntryViewReads(scroller, shown, byKey, acts);

  const doors: CardDoors = useMemo(
    () => ({ tasks, agents, acts, resolve, onViewThread: undefined }),
    [tasks, agents, acts, resolve],
  );

  const unpinAll = (thread: ManagerThreadView) => {
    for (const message of [thread.root, ...thread.askedEarlier, ...thread.replies]) {
      if (isChatPinned(message)) pin(message.id, false);
    }
  };

  return (
    <FeedViewReadsProvider value={viewReads}>
      <FeedCards>
        {entries.map((entry) => (
          <ViewedCard key={entry.key} viewKey={entry.key}>
            <ManagerThreadCard
              entry={entry}
              doors={doors}
              near
              pinned={{ onUnpin: () => unpinAll(entry.thread) }}
            />
          </ViewedCard>
        ))}
      </FeedCards>
    </FeedViewReadsProvider>
  );
}

const THREAD_PANE = "[data-thread-pane]";

function entryRoot(entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>): string | undefined {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return chatAskMessage(entry.item);
    case FEED_ENTRY.MANAGER_THREAD:
      return entry.thread.rootId;
    case FEED_ENTRY.AGENT_FAILED:
      return undefined;
  }
}

function entryHoldsThread(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  tab: ThreadStripTab,
): boolean {
  switch (entry.kind) {
    case FEED_ENTRY.MANAGER_THREAD:
      return entry.thread.agentId === tab.manager && entry.thread.rootId === tab.thread;
    case FEED_ENTRY.TASK_THREAD:
      return entry.item.agentId === tab.manager && chatAskMessage(entry.item) === tab.thread;
    case FEED_ENTRY.AGENT_FAILED:
      return false;
  }
}

function paneHoldsFocus(mark: HTMLElement | null): boolean {
  const pane = mark?.closest(THREAD_PANE);
  const focused = document.activeElement;

  return pane != null && focused !== null && pane.contains(focused);
}

function EntryStanding({
  entry,
  doors,
  keys,
}: {
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;
  doors: CardDoors;
  keys: boolean;
}): React.JSX.Element | null {
  const mark = useRef<HTMLSpanElement>(null);
  const { standing } = useCardStanding(entry, doors);
  const press = standing?.press?.onPress;
  const holds = () => paneHoldsFocus(mark.current);

  useAppCommand(
    APP_COMMAND.RESOLVE,
    keys && press !== undefined ? () => (holds() ? press() : undefined) : undefined,
    holds,
  );

  return standing === undefined ? null : (
    <span ref={mark} className="contents">
      <StandingMark standing={standing} />
    </span>
  );
}

export function ThreadStanding({
  tasks,
  agents,
  inbox,
  holder,
  managerId,
  workspaceId,
  root,
  keys,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  inbox: Pick<HeldTaskInboxControl, "board">;
  holder: InboxAnyHolder;
  managerId: string;
  workspaceId: string;
  root: string;
  keys: boolean;
}): React.JSX.Element | null {
  const groups = useManagerFeedGroups(holder, inbox.board.open, inbox.board.settled);

  return (
    <GroupsStanding
      tasks={tasks}
      agents={agents}
      groups={groups}
      managerId={managerId}
      workspaceId={workspaceId}
      holds={(entry) => entryRoot(entry) === root}
      keys={keys}
    />
  );
}

export function FeedThreadStanding({
  tasks,
  agents,
  groups,
  workspaceId,
  tab,
  keys,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  groups: readonly InboxGroup<InboxAnyHolder>[];
  workspaceId: string | undefined;
  tab: ThreadStripTab | InboxThreadStripTab;
  keys: boolean;
}): React.JSX.Element | null {
  const holds = (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) =>
    tab.kind === STRIP_TAB_KIND.THREAD
      ? entryHoldsThread(entry, tab)
      : entry.kind === FEED_ENTRY.TASK_THREAD && entry.item.id === tab.inboxThread;

  return workspaceId === undefined ? null : (
    <GroupsStanding
      tasks={tasks}
      agents={agents}
      groups={groups}
      managerId={undefined}
      workspaceId={workspaceId}
      holds={holds}
      keys={keys}
    />
  );
}

function GroupsStanding({
  tasks,
  agents,
  groups,
  managerId,
  workspaceId,
  holds,
  keys,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  groups: readonly InboxGroup<InboxAnyHolder>[];
  managerId: string | undefined;
  workspaceId: string;
  holds: (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => boolean;
  keys: boolean;
}): React.JSX.Element | null {
  const readerId = tasks.me;
  const now = useMinute();
  const marks = useInboxReadMarks({ workspaceId, readerId });
  const acts = useFeedActs(marks);
  const resolve = useInboxResolver();
  const { threads } = useFeedThreads(readerId, workspaceId);

  const entries = useMemo(
    () =>
      inboxFeedEntries({
        groups,
        threads,
        agents: NO_FAILED_AGENTS,
        readerId,
        now,
        managerId,
      }),
    [threads, groups, readerId, now, managerId],
  );

  const entry = entries.find(holds);

  const doors: CardDoors = useMemo(
    () => ({ tasks, agents, acts, resolve, onViewThread: undefined }),
    [tasks, agents, acts, resolve],
  );

  return entry === undefined ? null : (
    <EntryStanding key={entry.key} entry={entry} doors={doors} keys={keys} />
  );
}
