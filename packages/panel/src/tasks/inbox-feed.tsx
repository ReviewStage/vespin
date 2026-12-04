import type { ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND, type Entity } from "@repo/features/entity-kind";
import { type HeldReminders, heldReminders } from "@repo/features/held-reminder-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT, type InboxDraft } from "@repo/features/inbox-draft";
import {
  earlierRepliesWords,
  FEED_ENTRY,
  FEED_NEED_WORDS,
  FEED_NOTHING_LAID,
  FEED_SECTION,
  FEED_VIEW,
  type FeedAgentFailed,
  type FeedEntry,
  type FeedFresh,
  type FeedLaid,
  type FeedManagerThread,
  type FeedOrder,
  type FeedTaskThread,
  type FeedView,
  feedEntryRead,
  feedFresh,
  feedInboxCount,
  feedLaidRead,
  feedLay,
  feedOrder,
  feedReminderMark,
  feedUnreadCount,
  inboxFeedEntries,
  itemMessageReminder,
  type MessageReminder,
  threadMessageReminder,
  threadReminderDue,
} from "@repo/features/inbox-feed-model";
import {
  holderName,
  holderTask,
  holderWorkspaceId,
  INBOX_EARLIER_WORDS,
  INBOX_FEED_EMPTY,
  INBOX_NOT_READ,
  type InboxAnyHolder,
  type InboxGroup,
  isUnread,
  MARK_ALL_READ,
} from "@repo/features/inbox-list-model";
import type { UndeliveredReply } from "@repo/features/inbox-undelivered";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
  inboxThreadWithOlder,
  openAskOf,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  CHAT_THREAD_LINE,
  type ChatAskResolve,
  type ChatThreadAsk,
  chatAskMessage,
  chatAskOf,
  chatAsksByMessage,
  chatThreadAsk,
  chatThreadLines,
  managerAskMessage,
} from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  MANAGER_THREAD_REPLIES_SHOWN,
  type ManagerThreadMessage,
  type ManagerThreadView,
  threadClientKeys,
  withChatReplies,
} from "@repo/features/manager-threads-live";
import {
  type NewLine,
  type NewLineHolds,
  type NewLineMark,
  type NewLineMessage,
  newLineAt,
  newLineHolds,
  newLineOf,
} from "@repo/features/new-line-model";
import { READ_MARK } from "@repo/features/read-mark";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { type ShownHolds, type ShownReply, shownHolds } from "@repo/features/shown-replies-model";
import { readFailedWords, readingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  BUTTON_SIZE,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChannelMessage,
  ChoiceBar,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FeedCard,
  FeedCardSkeleton,
  GROUP_LOOK,
  GroupHeader,
  IconButton,
  type KeptPlace,
  NEW_ITEMS_TOWARD,
  NewItemsPill,
  NewMessagesRule,
  QuietWords,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
  STATUS_TONE,
  TEXT_BUTTON_TONE,
  TextButton,
  Tooltip,
  useChangedAround,
  useMinute,
  useNearView,
  useNewAbove,
} from "@repo/ui";
import {
  Conversation,
  ConversationContent,
  ConversationLanding,
  ConversationScrollButton,
} from "@repo/ui/conversation";
import { CheckCheckIcon } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import {
  type InboxThreadStripTab,
  inboxThreadTab,
  TAB_WORDS,
  type ThreadStripTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { useMutation, useQuery } from "@tanstack/react-query";
import { absurd, Schema } from "effect";
import {
  createContext,
  Fragment,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ActResult } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { entityMark } from "../entities/entity-mark.js";
import { unreadShown } from "../failure-report.js";
import { useFindOpen } from "../find-in-tab.js";
import { managerChatQuery } from "../live-reads.js";
import { centerWithin, topWithin } from "../scroll-within.js";
import {
  useFailedAgents,
  useNamedTask,
  useTaskListCollections,
  useTaskListRow,
  useTaskNames,
} from "../task-list-collections.js";
import { showToast } from "../toast.js";
import { keptKey, useKept } from "../use-kept.js";
import { useWindowReturned } from "../use-page-visible.js";
import { agentName } from "./agent-model.js";
import { AgentPicturesProvider, useAgentPictureDoor } from "./agent-pictures.js";
import { type AgentSubject, lineSubject } from "./agent-ref.js";
import { AgentTabFoot, AgentTabFrame } from "./agent-tab-frame.js";
import { useChatMessageActions, useMessageActions } from "./chat-message-actions.js";
import {
  AskAnswerMessage,
  AskResolvedMessage,
  ChatThreadMessage,
  FEED_WRITER,
  FeedMessage,
  type FeedWriter,
  HeldItemMessage,
  type ItemWriter,
} from "./feed-message.js";
import {
  type FeedViewReads,
  FeedViewReadsProvider,
  useFeedViewReads,
  useViewedCard,
} from "./feed-view-reads.js";
import {
  type HeldReply,
  HeldReplyMessage,
  type MessageAuthor,
  useReaderAuthor,
} from "./held-reply.js";
import { answerKeywords } from "./inbox-answer-box.js";
import { HeldControls, OptionKeysContext } from "./inbox-ask-controls.js";
import { useInboxResolver } from "./inbox-close.js";
import { useInboxFeedAsked } from "./inbox-feed-asked.js";
import { InboxEmpty } from "./inbox-list.js";
import { InboxPictures } from "./inbox-pictures.js";
import { type MessageRemind, type MessageReminding, messageReminding } from "./inbox-remind.js";
import { KeysSheet, type SheetGroup } from "./keys-sheet.js";
import {
  ChatMessageAsk,
  ItemReplyBox,
  type ManagerAsks,
  ManagerAsksProvider,
  useMessageResolve,
} from "./manager-chat-ask.js";
import { type ChatReact, ChatReactions, useChatReact } from "./manager-chat-reactions.js";
import { ManagerThreadBox, ManagerThreadTab, type ThreadOpening } from "./manager-chat-tab.js";
import { THREAD_WORDS } from "./manager-chat-threads.js";
import { useManagerFeedGroups } from "./manager-inbox-count.js";
import {
  AgentPlaceMentions,
  HolderPlaceMentions,
  SharedMentionsProvider,
} from "./task-mentions.js";
import type { AgentsControl } from "./use-agents.js";
import { useFeedThreads } from "./use-feed-threads.js";
import { type InboxReadMarks, useInboxReadMarks, useReadOnOpen } from "./use-inbox-read-marks.js";
import { useKnownNames } from "./use-known-names.js";
import {
  type HeldTaskInboxControl,
  type InboxImageReads,
  type PendingInboxReply,
  pendingRepliesOn,
  type TaskInboxControl,
  undeliveredRepliesOn,
  useTaskInbox,
} from "./use-task-inbox.js";
import type { TasksControl } from "./use-tasks-tab.js";
import { type ThreadOlder, useThreadOlder } from "./use-thread-older.js";

export const FEED_WORDS = {
  LIST: "Show",
  NEEDS_YOU: "Needs you",
  NEW: "New",
  INBOX: "Inbox",
  ALL: "All",
  AGENT_FAILED: "Agent failed",
  SHOW_ALL: INBOX_FEED_EMPTY.SHOW_ALL,
  READING: readingWords("your inbox"),
  MARK_REFUSED: "Couldn't mark the thread. Try again.",
  REMIND_REFUSED: "Couldn't set the thread's reminder. Try again.",
  OLDER_NOT_READ: readFailedWords("your earlier Manager threads"),
  EARLIER_MESSAGES: INBOX_EARLIER_WORDS.EARLIER_MESSAGES,
  READING_EARLIER: INBOX_EARLIER_WORDS.READING_EARLIER,
  EARLIER_NOT_READ: INBOX_EARLIER_WORDS.EARLIER_NOT_READ,
} as const;

// Note that the key is the one the three lists were kept under, so a reader who kept All keeps it, and one who kept Needs you or Unread, which no longer decode, opens on the Inbox.
const KEPT_VIEW = keptKey(
  "app.inboxList",
  Schema.fromJsonString(Schema.Literals(Object.values(FEED_VIEW))),
);

const LATEST_REPLIES = MANAGER_THREAD_REPLIES_SHOWN;

const READER_SCROLLS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

const FEED_PAGE = 20;

const NO_MESSAGES: readonly InboxMessage[] = [];

const FEED_SKELETON_CARDS = [
  { place: "120px", messages: [["92%", "64%"], ["48%"]] },
  { place: "96px", messages: [["72%"]] },
  { place: "140px", messages: [["88%", "40%"], ["56%"]] },
] as const;

const SKELETON_NAME = "112px";
const SKELETON_TIME = "40px";

interface FeedActs {
  readonly marks: InboxReadMarks;
  readonly markAgent: (input: {
    readonly agentId: string;
    readonly readMark: (typeof READ_MARK)[keyof typeof READ_MARK];
    readonly unreadFrom?: { readonly messageId: string; readonly sentAt: number };
    readonly thread?: string;
  }) => void;
  readonly letGo: (itemId: string, dueAt: number) => void;
  readonly remindThread: (input: {
    readonly agentId: string;
    readonly thread: string;
    readonly until: number | null;
    readonly messageId?: string;
  }) => void;
}

/** What a thread's mark or reminder answers. */
type ThreadWriteAnswer =
  | ActResult<typeof ACT_KIND.AGENTS_MARK_READ>
  | ActResult<typeof ACT_KIND.AGENTS_REMIND_THREAD>;

/** Says a thread's mark or reminder the service refused, once the host took back its write drawn over the thread. */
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

function useFeedActs(marks: InboxReadMarks): FeedActs {
  const { mutate: markAgent } = useMutation({
    ...actMutation(ACT_KIND.AGENTS_MARK_READ),
    onSuccess: threadWriteRefused(FEED_WORDS.MARK_REFUSED),
  });

  const { mutate: remindThread } = useMutation({
    ...actMutation(ACT_KIND.AGENTS_REMIND_THREAD),
    onSuccess: threadWriteRefused(FEED_WORDS.REMIND_REFUSED),
  });

  const { mutate: remind } = useMutation(actMutation(ACT_KIND.AGENTS_INBOX_REMIND));

  return useMemo(
    () => ({
      marks,
      markAgent: (input) => markAgent(input),
      letGo: (itemId, dueAt) => remind({ itemId, until: null, dueAt }),
      remindThread: (input) => remindThread(input),
    }),
    [marks, markAgent, remind, remindThread],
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
  const { mark, items, dueItems } = feedEntryRead(entry);

  if (mark !== undefined) {
    acts.markAgent(
      mark.thread === undefined
        ? { agentId: mark.agentId, readMark: READ_MARK.READ }
        : { agentId: mark.agentId, readMark: READ_MARK.READ, thread: mark.thread },
    );
  }

  readItems(items, by, acts, drafted);

  for (const { item, dueAt } of dueItems) acts.letGo(item.id, dueAt);
}

function removeDue(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  acts: FeedActs,
  now: number,
): void {
  if (entry.kind === FEED_ENTRY.TASK_THREAD) {
    void acts.marks.onRemind(entry.item, null);

    return;
  }

  if (entry.kind !== FEED_ENTRY.MANAGER_THREAD) return;
  const { thread } = entry;

  if (threadReminderDue(thread, now)) {
    acts.remindThread({ agentId: thread.agentId, thread: thread.rootId, until: null });
  }

  for (const { item } of feedEntryRead(entry).dueItems) {
    void acts.marks.onRemind(item, null, { quiet: true });
  }
}

function removeDueOf(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  acts: FeedActs,
  now: number,
): (() => void) | undefined {
  if (!entry.due) return undefined;

  return () => removeDue(entry, acts, now);
}

function readEntry(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  acts: FeedActs,
  drafted?: ItemDrafted,
): void {
  readSeen(entry, READ_BY.HAND, acts, drafted);
}

function EarlierFold({ count, onOpen }: { count: number; onOpen: () => void }): ReactNode {
  if (count <= 0) return null;

  return (
    <div className="ps-channel-text text-caption">
      <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={onOpen}>
        {earlierRepliesWords(count)}
      </TextButton>
    </div>
  );
}

/**
 * The line under a thread's first message where messages older than those
 * the account's items carry stand, which asks for the page of them as it
 * nears the view, so they are laid among those drawn as the reader scrolls
 * up to them; where its last ask failed, that failure with Try again. Note
 * that the page lands below this line and above the message the reader is
 * on, which the feed's scroll anchoring holds still.
 */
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

function NewRule({ lands = false }: { lands?: boolean | undefined }): React.JSX.Element {
  const rule = <NewMessagesRule />;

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

const NewLinesContext = createContext<NewLineHolds | undefined>(undefined);

const HeldRemindersContext = createContext<HeldReminders | undefined>(undefined);

function useHeldReminder(
  key: string,
  ready: boolean,
  fresh: MessageReminder | undefined,
  standing: boolean,
): MessageReminder | undefined {
  const feed = useContext(HeldRemindersContext);

  return feed?.held(key, ready, fresh, standing);
}

function withHeld(
  reminding: MessageReminding,
  messageId: string,
  held: MessageReminder | undefined,
): MessageReminding {
  return held?.messageId === messageId
    ? { ...reminding, reminded: true, remindedAt: held.at }
    : reminding;
}

function useReminderLetGo(key: string): () => void {
  const feed = useContext(HeldRemindersContext);

  return () => feed?.letGo(key);
}

function lettingGo(letGo: () => void, act: (() => void) | undefined): (() => void) | undefined {
  return act === undefined
    ? undefined
    : () => {
        letGo();
        act();
      };
}

const ShownRepliesContext = createContext<ShownHolds | undefined>(undefined);

function useShownReplies<Reply extends ShownReply>(
  key: string,
  ready: boolean,
  replies: readonly Reply[],
  partial: boolean,
): readonly Reply[] {
  const feed = useContext(ShownRepliesContext);

  return feed === undefined
    ? replies.slice(-LATEST_REPLIES)
    : feed.shown(key, ready, replies, { count: LATEST_REPLIES, partial });
}

function useNewLine(key: string, ready: boolean, fresh: NewLine): NewLine {
  const feed = useContext(NewLinesContext);
  const [own] = useState(newLineHolds);

  return (feed ?? own).line(key, ready, fresh);
}

function useItemPlace(holder: InboxAnyHolder, tasks: TasksControl): string {
  const task = useNamedTask(holderTask(holder)?.id, tasks.typedNames);

  return task?.name ?? holderName(holder);
}

function PlaceMark({ entity, name }: { entity: Entity; name: string }): ReactNode {
  const known = useKnownNames();

  return entityMark(entity, { name, known, workspace: "", tiles: undefined, standing: undefined });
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
  reader,
  inbox,
  agent,
  images,
  under,
  onView,
  onMarkUnread,
  reminding,
}: {
  item: InboxItem;
  line: ItemLine;
  reader: MessageAuthor | undefined;
  inbox: TaskInboxControl | undefined;
  agent: ItemWriter;
  images: InboxImageReads;
  under?: ReactNode;
  onView: (() => void) | undefined;
  onMarkUnread: () => void;
  reminding: (messageId: string) => MessageReminding;
}): ReactNode {
  if (line.kind !== ITEM_LINE.HELD) {
    const held: HeldReply =
      line.kind === ITEM_LINE.SENDING
        ? { sending: true, reply: line.reply }
        : { sending: false, reply: line.reply };

    return inbox === undefined ? null : (
      <HeldReplyMessage held={held} item={item} inbox={inbox} author={reader} />
    );
  }

  return (
    <HeldItemMessage
      item={item}
      message={line.message}
      agent={agent}
      images={images}
      under={under}
      onView={onView}
      onMarkUnread={onMarkUnread}
      {...reminding(line.message.id)}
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

interface CardDoors {
  readonly tasks: TasksControl;
  readonly agents: AgentsControl;
  readonly acts: FeedActs;
  readonly onViewThread: ((viewed: ViewedThread) => void) | undefined;
}

export interface ViewedThread {
  readonly tab: InboxThreadStripTab | ThreadStripTab;
  readonly unread: boolean;
  readonly mark?: NewLineMark | undefined;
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

interface ItemInboxes {
  readonly get: (itemId: string) => TaskInboxControl | undefined;
  readonly set: (itemId: string, control: TaskInboxControl) => void;
  readonly letGo: (itemId: string, control: TaskInboxControl) => void;
  readonly subscribe: (itemId: string, heard: () => void) => () => void;
  readonly claim: (itemId: string, held: ItemHeld) => () => void;
}

function itemInboxes(
  onClaimed: (
    change: (was: ReadonlyMap<string, ItemHeld>) => ReadonlyMap<string, ItemHeld>,
  ) => void,
): ItemInboxes {
  const held = new Map<string, TaskInboxControl>();
  const ears = new Map<string, Set<() => void>>();
  const claims = new Map<string, number>();

  const tell = (itemId: string) => {
    for (const heard of ears.get(itemId) ?? []) heard();
  };

  return {
    get: (itemId) => held.get(itemId),
    set: (itemId, control) => {
      if (held.get(itemId) === control) return;
      held.set(itemId, control);
      tell(itemId);
    },
    letGo: (itemId, control) => {
      if (held.get(itemId) !== control) return;
      held.delete(itemId);
      tell(itemId);
    },
    subscribe: (itemId, heard) => {
      const heardHere = ears.get(itemId) ?? new Set();
      heardHere.add(heard);
      ears.set(itemId, heardHere);

      return () => {
        heardHere.delete(heard);

        if (heardHere.size === 0) ears.delete(itemId);
      };
    },
    claim: (itemId, at) => {
      const count = claims.get(itemId) ?? 0;
      claims.set(itemId, count + 1);

      if (count === 0) onClaimed((was) => new Map(was).set(itemId, at));

      return () => {
        const left = (claims.get(itemId) ?? 1) - 1;

        if (left > 0) {
          claims.set(itemId, left);

          return;
        }

        claims.delete(itemId);
        onClaimed((was) => {
          const next = new Map(was);
          next.delete(itemId);

          return next;
        });
      };
    },
  };
}

const ItemInboxesContext = createContext<ItemInboxes | undefined>(undefined);

function ItemInboxHost({
  inboxes,
  itemId,
  held,
  readerId,
  agents,
}: {
  inboxes: ItemInboxes;
  itemId: string;
  held: ItemHeld;
  readerId: string | undefined;
  agents: AgentsControl;
}): null {
  const inbox = useTaskInbox(itemInboxInput(held, readerId, agents));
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

export function FeedThreadsProvider({
  readerId,
  agents,
  tasks,
  children,
}: {
  readerId: string | undefined;
  agents: AgentsControl;
  tasks: TasksControl;
  children: ReactNode;
}): React.JSX.Element {
  const [claimed, setClaimed] = useState(NO_CLAIMS);
  const [inboxes] = useState(() => itemInboxes(setClaimed));
  const taskNames = useTaskNames(tasks.typedNames);

  const naming = useMemo(
    () => ({ tasks: taskNames, models: agents.models }),
    [taskNames, agents.models],
  );

  return (
    <SharedMentionsProvider
      workspace={tasks.workspace}
      workspaces={tasks.workspaces}
      naming={naming}
      me={readerId}
      onOpenTask={tasks.onShowMention}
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
  dueAt?: number | undefined;
  onRemoveDue?: (() => void) | undefined;
}

function HeldTaskThread({
  inboxes,
  ...props
}: TaskThreadProps & { inboxes: ItemInboxes }): React.JSX.Element {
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

function OwnTaskThread(props: TaskThreadProps): React.JSX.Element {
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

  return (
    <HolderPlaceMentions holder={holder}>
      {inboxes === undefined ? (
        <OwnTaskThread {...props} />
      ) : (
        <HeldTaskThread {...props} inboxes={inboxes} />
      )}
    </HolderPlaceMentions>
  );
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
  onRemoveDue,
  inbox,
  dueAt,
}: TaskThreadProps & {
  inbox: TaskInboxControl | undefined;
}): React.JSX.Element {
  const readerId = tasks.me;
  const reader = useReaderAuthor(readerId);
  const now = useMinute();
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

  const item = newerItem(held, whole);
  const [earlierOpen, setEarlierOpen] = useState(allReplies);
  const scope = useRef<HTMLDivElement>(null);
  const markUnread = () => void marks.onMark(row, true);
  const carried = item?.thread ?? NO_MESSAGES;
  const older = useThreadOlder(item?.id, holderWorkspaceId(holder), carried);

  const thread = useMemo(
    () => inboxThreadWithOlder(carried, older.messages),
    [carried, older.messages],
  );

  const pending =
    inbox === undefined || item === undefined ? [] : pendingRepliesOn(inbox.pendingReplies, item);

  const undelivered =
    inbox === undefined || item === undefined ? [] : undeliveredRepliesOn(inbox, item);

  const finding = useFindOpen();

  const resolves = useMemo(
    () => (item === undefined ? [] : chatThreadAsk(item, thread).resolves),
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

  const [root, ...replies] = drawnThread;
  const latest = useShownReplies(row.id, item !== undefined && boxed, replies, false);
  const earlier = earlierOpen || finding ? [] : replies.slice(0, replies.length - latest.length);

  const shown = replies.slice(earlier.length);
  const skipped = earlier.length;

  const keys = useMemo(() => {
    const [first, ...rest] = drawnThread;
    const drawn = first === undefined ? [] : [first, ...rest.slice(skipped)];

    return drawn.flatMap((each) => [
      each.id,
      ...(resolvedAfter.get(each.id) ?? []).map((resolve) => resolve.id),
    ]);
  }, [drawnThread, skipped, resolvedAfter]);

  const line = useNewLine(
    row.id,
    item !== undefined && boxed,
    newLineOf({
      root: root === undefined ? undefined : itemLineMessage(root, readerId),
      replies: replies.map((each) => itemLineMessage(each, readerId)),
      unread,
    }),
  );

  // Note that replies that landed since the feed laid the card take New, so the reader finds what came while they read on.
  const fresh = useFreshReplies(row.id);

  const newAt = newLineAt(
    shown.map((each) => itemLineMessage(each, readerId)),
    fresh?.first ?? line,
  );

  const newId = newAt === undefined ? undefined : shown[newAt]?.id;
  const ask = item === undefined ? undefined : chatAskOf(item, readerId);
  const asking = openAskOf(thread);

  const askedAt = ask?.kind === CHAT_ASK.OTHER ? asking?.message.id : undefined;

  const askUnder =
    ask?.kind === CHAT_ASK.OTHER ? (
      <HeldControls
        ask={ask.ask}
        title={ask.item.title}
        draft={inbox?.draftOf(ask.item) ?? EMPTY_INBOX_DRAFT}
      />
    ) : null;

  const standing = item === undefined ? undefined : itemMessageReminder(item, now, dueAt);

  const heldMark = useHeldReminder(
    row.id,
    item !== undefined && boxed,
    standing,
    item?.remindAt !== undefined || dueAt !== undefined,
  );

  const letGo = useReminderLetGo(row.id);

  const remindOn = (until: number | null, messageId: string) => {
    letGo();
    void marks.onRemind(row, until, undefined, messageId);
  };

  const lineOf = (key: string, line: ItemLine) =>
    item === undefined ? null : (
      <ItemMessage
        key={key}
        item={item}
        line={line}
        reader={reader}
        inbox={inbox}
        agent={writer}
        images={images}
        under={line.kind === ITEM_LINE.HELD && line.message.id === askedAt ? askUnder : undefined}
        onView={onView}
        onMarkUnread={markUnread}
        reminding={(messageId) =>
          withHeld(
            messageReminding(messageId, standing, remindOn, onRemoveDue),
            messageId,
            heldMark,
          )
        }
      />
    );

  const message = (each: InboxMessage) => (
    <>
      {lineOf(each.id, { kind: ITEM_LINE.HELD, message: each })}
      {item === undefined
        ? null
        : (resolvedAfter.get(each.id) ?? []).map((resolve) => (
            <AskResolvedMessage key={resolve.id} item={item} resolve={resolve} images={images} />
          ))}
    </>
  );

  if (item === undefined) return <>{frame(null, null, keys)}</>;

  return (
    <InboxPictures itemId={item.id} control={images}>
      {frame(
        <div ref={scope} className="contents">
          {root === undefined ? null : message(root)}
          {earlier.length === 0 ? <ThreadOlderLine older={older} /> : null}
          <EarlierFold count={earlier.length} onOpen={() => setEarlierOpen(true)} />
          {shown.map((each) => (
            <div key={each.id} className="contents">
              {each.id === newId ? <NewRule lands={allReplies} /> : null}
              {message(each)}
            </div>
          ))}
          {undelivered.map((reply) => lineOf(reply.key, { kind: ITEM_LINE.UNDELIVERED, reply }))}
          {pending.map((reply) => lineOf(reply.key, { kind: ITEM_LINE.SENDING, reply }))}
        </div>,
        !boxed || inbox === undefined ? null : (
          <ItemReplyBox
            inbox={inbox}
            agents={agents}
            readerId={readerId}
            item={item}
            ask={ask?.kind === CHAT_ASK.READER ? ask.ask : undefined}
            agent={agentRow}
            keywords={answerKeywords(holder, item)}
            replyScope={scope}
            threadReply={managerAskMessage(item, agentRow?.kind) !== undefined}
          />
        ),
        keys,
      )}
    </InboxPictures>
  );
}

function TaskThreadCard({
  entry,
  whole,
  doors,
  near,
}: {
  entry: FeedTaskThread<InboxAnyHolder, InboxRow>;
  whole: InboxItem | undefined;
  doors: CardDoors;
  near: boolean;
}): React.JSX.Element {
  const { tasks, agents, acts, onViewThread } = doors;
  const now = useMinute();
  const { holder } = entry;
  const current = useCurrentCard(entry.key);
  const removeDue = lettingGo(useReminderLetGo(entry.item.id), removeDueOf(entry, acts, now));
  const task = holderTask(holder);
  const place = useItemPlace(holder, tasks);
  const inboxes = useContext(ItemInboxesContext);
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
      glyph={<PlaceMark entity={holderEntity(holder, entry.item.agentId)} name={place} />}
      onOpenPlace={openPlace}
      unread={entry.unread}
      need={entry.need === undefined ? undefined : FEED_NEED_WORDS[entry.need]}
      reminder={feedReminderMark(entry, removeDue)}
    >
      <CardOptionKeys current={current}>
        <TaskThread
          holder={holder}
          row={entry.item}
          unread={isUnread(entry.item)}
          dueAt={entry.dueAt}
          whole={whole}
          tasks={tasks}
          agents={agents}
          marks={acts.marks}
          allReplies={false}
          onView={viewThread}
          onRemoveDue={removeDue}
          boxed={near}
          frame={(messages, box) => (
            <>
              {messages}
              <ReplyBoxPart>{box}</ReplyBoxPart>
            </>
          )}
        />
      </CardOptionKeys>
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
    <AgentTabFrame label={TAB_WORDS.THREAD}>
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
  manager,
  models,
  readerId,
  react,
  onOpenManager,
  onView,
  onMarkUnread,
  remind,
  reminded,
  remindedAt,
  onRemoveReminder,
}: {
  thread: ManagerThreadView;
  message: ManagerThreadMessage;
  manager: ListedAgent | undefined;
  models: AgentsControl["models"];
  readerId: string | undefined;
  react: ChatReact;
  onOpenManager: () => void;
  onView: () => void;
  onMarkUnread: () => void;
  remind: MessageRemind | undefined;
  reminded: boolean;
  remindedAt?: number | undefined;
  onRemoveReminder?: (() => void) | undefined;
}): React.JSX.Element {
  const byManager = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;

  const resolve = useMessageResolve(message.id);

  const actions = useChatMessageActions({
    message,
    react,
    onThread: onView,
    link: { kind: LINK_DESTINATION.MESSAGE, agentId: thread.agentId, messageId: message.id },
    onMarkUnread,
    resolve,
    remind,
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
      };

  return (
    <ChatThreadMessage
      message={message}
      writer={writer}
      reminded={reminded}
      remindedAt={remindedAt}
      onRemoveReminder={onRemoveReminder}
      actions={actions}
      under={
        <>
          <ChatMessageAsk messageId={message.id} />
          <ChatReactions message={message} react={react} />
        </>
      }
    />
  );
}

function managerCardLines(
  thread: ManagerThreadView,
  asks: ManagerAsks | undefined,
): ReturnType<typeof chatThreadLines<ManagerThreadMessage, InboxItem>> {
  const drawn = [thread.root, ...thread.replies];
  const held = [thread.root, ...thread.askedEarlier, ...thread.replies];

  const threadAsks: ChatThreadAsk<InboxItem>[] = held.flatMap((message) => {
    const item = asks?.byMessage.get(message.id);

    return item === undefined ? [] : [chatThreadAsk(item, item.thread ?? NO_MESSAGES)];
  });

  const drawnIds = new Set(drawn.map((message) => message.id));
  const firstShown = thread.replies[0]?.createdAt;
  const newest = Math.max(...drawn.map((message) => message.createdAt));
  const folding = thread.replyCount > thread.replies.length;

  return chatThreadLines(drawn, threadAsks, held).filter((line) => {
    if (line.kind === CHAT_THREAD_LINE.CHAT) return true;

    if (line.kind === CHAT_THREAD_LINE.RESOLVED) {
      const asked = chatAskMessage(line.item);

      return (
        !folding ||
        firstShown === undefined ||
        line.resolve.at >= firstShown ||
        (asked !== undefined && drawnIds.has(asked))
      );
    }

    if (line.message.answers === undefined) return line.message.createdAt >= newest;

    if (!folding || firstShown === undefined) return true;
    const asked = chatAskMessage(line.item);

    return line.message.createdAt >= firstShown || (asked !== undefined && drawnIds.has(asked));
  });
}

interface ManagerAsksRead {
  readonly manager: ListedAgent | undefined;
  readonly asks: ManagerAsks | undefined;
}

function useManagerAsks(
  managerId: string,
  tasks: TasksControl,
  agents: AgentsControl,
): ManagerAsksRead {
  const readerId = tasks.me;
  const { agents: listed } = useTaskListCollections();
  const manager = useTaskListRow(listed, managerId);

  const inbox = useTaskInbox({
    taskId: undefined,
    agentId: managerId,
    shown: tasks.shown,
    waiting: false,
    readerId,
    agents,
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
            agents,
            readerId,
            workspaceId: manager.workspaceId,
            onResolve,
          },
    [manager, open, settled, managerId, inbox, agents, readerId, onResolve],
  );

  return { manager, asks };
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
  const { manager, asks } = useManagerAsks(tab.manager, tasks, agents);

  if (manager === undefined) return null;

  return (
    <ManagerAsksProvider value={asks}>
      <AgentPlaceMentions agent={manager}>
        <ManagerThreadTab
          key={tab.thread}
          agent={manager}
          control={agents}
          shown={tasks.shown}
          root={tab.thread}
          opened={opened}
        />
      </AgentPlaceMentions>
    </ManagerAsksProvider>
  );
}

function ManagerThreadCard({
  entry,
  doors,
  near,
}: {
  entry: FeedManagerThread<InboxAnyHolder, InboxRow>;
  doors: CardDoors;
  near: boolean;
}): React.JSX.Element {
  const { tasks, agents, acts, onViewThread } = doors;
  const readerId = tasks.me;
  const now = useMinute();
  const current = useCurrentCard(entry.key);
  const chat = useQuery(managerChatQuery(near ? entry.thread.agentId : undefined)).data;

  const read = useMemo(
    () => withChatReplies(entry.thread, chat?.messages, readerId),
    [entry.thread, chat?.messages, readerId],
  );

  const kept = useShownReplies(entry.key, near, read.replies, true);
  const newest = new Map([...read.askedEarlier, ...read.replies].map((reply) => [reply.id, reply]));
  const shown = kept.map((reply) => newest.get(reply.id) ?? reply);
  const shownIds = new Set(shown.map((reply) => reply.id));

  const thread: ManagerThreadView = {
    ...read,
    replies: shown,
    askedEarlier: read.askedEarlier.filter((reply) => !shownIds.has(reply.id)),
  };

  const { manager, asks } = useManagerAsks(thread.agentId, tasks, agents);
  const scope = useRef<HTMLDivElement>(null);
  const pictures = useAgentPictureDoor(thread.agentId);
  const react = useChatReact(thread.agentId);

  const drafted: ItemDrafted =
    asks === undefined ? undefined : (item) => holdsDraft(asks.inbox.draftOf(item));

  const viewThread = () => {
    if (onViewThread !== undefined) {
      onViewThread({
        tab: threadTab(thread.rootId, thread.agentId),
        unread: entry.unread,
        mark: { unread: thread.unread, readThrough: thread.readThrough },
      });
      readEntry(entry, acts, drafted);

      return;
    }

    readEntry(entry, acts, drafted);
    tasks.agentView.onOpen(thread.agentId);
    tasks.onRevealMessage(
      { kind: LINK_DESTINATION.MESSAGE, agentId: thread.agentId, messageId: thread.rootId },
      true,
    );
  };

  const openManager = () => {
    readEntry(entry, acts, drafted);
    tasks.agentView.onOpen(thread.agentId);
  };

  const markUnreadFrom = (message: ManagerThreadMessage) =>
    acts.markAgent({
      agentId: thread.agentId,
      readMark: READ_MARK.UNREAD,
      unreadFrom: { messageId: message.id, sentAt: message.createdAt },
      thread: thread.rootId,
    });

  const replied = thread.replies.map((each) => threadLineMessage(each, readerId));

  const newLine = useNewLine(
    entry.key,
    near,
    newLineOf({
      root: threadLineMessage(thread.root, readerId),
      replies: replied,
      replyCount: thread.replyCount,
      unread: thread.unread,
      readThrough: thread.readThrough,
    }),
  );

  const fresh = useFreshReplies(entry.key);
  const newAt = newLineAt(replied, fresh?.first ?? newLine);
  const earlier = Math.max(0, thread.replyCount - thread.replies.length);

  const messages = [thread.root, ...thread.askedEarlier, ...thread.replies].map(
    (message) => message.id,
  );

  const standing = threadMessageReminder(thread, now);

  const held = useHeldReminder(
    entry.key,
    near,
    standing,
    thread.remindAt !== null && thread.remindAt > now,
  );

  const letGo = useReminderLetGo(entry.key);
  const onRemoveDue = lettingGo(letGo, removeDueOf(entry, acts, now));

  const remindOn = (until: number | null, messageId: string) => {
    letGo();
    acts.remindThread({
      agentId: thread.agentId,
      thread: thread.rootId,
      until,
      ...(until === null ? undefined : { messageId }),
    });
  };

  const line = (message: ManagerThreadMessage) => (
    <ThreadMessageLine
      key={message.id}
      thread={thread}
      message={message}
      manager={manager}
      models={agents.models}
      readerId={readerId}
      react={react}
      onOpenManager={openManager}
      onView={viewThread}
      onMarkUnread={() => markUnreadFrom(message)}
      {...withHeld(messageReminding(message.id, standing, remindOn, onRemoveDue), message.id, held)}
    />
  );

  const replyAt = new Map(thread.replies.map((reply, at) => [reply.id, at] as const));
  const landed = useMemo(() => threadClientKeys(read), [read]);

  const body = (
    <ManagerAsksProvider value={asks}>
      <AgentPicturesProvider value={pictures}>
        <div ref={scope} className="contents">
          {managerCardLines(thread, asks).map((each) => {
            if (each.kind === CHAT_THREAD_LINE.RESOLVED) {
              return asks === undefined ? null : (
                <AskResolvedMessage
                  key={each.resolve.id}
                  item={each.item}
                  resolve={each.resolve}
                  images={asks.inbox.images}
                />
              );
            }

            if (each.kind === CHAT_THREAD_LINE.INBOX) {
              return asks === undefined ? null : (
                <AskAnswerMessage
                  key={each.message.id}
                  item={each.item}
                  message={each.message}
                  images={asks.inbox.images}
                  onView={viewThread}
                  onRemoveDue={onRemoveDue}
                />
              );
            }

            const at = replyAt.get(each.message.id);

            return (
              <div key={each.message.id} className="contents">
                {at === 0 ? <EarlierFold count={earlier} onOpen={viewThread} /> : null}
                {at !== undefined && at === newAt ? <NewRule /> : null}
                {line(each.message)}
              </div>
            );
          })}
        </div>
      </AgentPicturesProvider>
      {manager === undefined || !near ? null : (
        <ManagerThreadBox
          agent={manager}
          control={agents}
          shown={false}
          root={thread.rootId}
          messages={messages}
          replyScope={scope}
          landed={landed}
          slack={thread.root.slackMirrored === true}
        />
      )}
    </ManagerAsksProvider>
  );

  const place =
    thread.managerTitle ?? (manager === undefined ? "" : agentName(manager, agents.models));

  usePlaceName(entry.key, place);

  return (
    <FeedCard
      current={current}
      place={place}
      glyph={
        <PlaceMark entity={{ kind: ENTITY_KIND.AGENT, agentId: thread.agentId }} name={place} />
      }
      onOpenPlace={openManager}
      unread={entry.unread}
      need={entry.need === undefined ? undefined : FEED_NEED_WORDS[entry.need]}
      reminder={feedReminderMark(entry, onRemoveDue)}
    >
      <CardOptionKeys current={current}>
        {manager === undefined ? (
          body
        ) : (
          <AgentPlaceMentions agent={manager}>{body}</AgentPlaceMentions>
        )}
      </CardOptionKeys>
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

function ReplyBoxPart({ children }: { children: ReactNode }): ReactNode {
  return children === null || children === undefined ? null : (
    <div data-place-part="box">{children}</div>
  );
}

function FeedEntryCard({
  entry,
  whole,
  doors,
  near,
}: {
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;
  whole: ReadonlyMap<string, InboxItem>;
  doors: CardDoors;
  near: boolean;
}): React.JSX.Element {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return (
        <TaskThreadCard entry={entry} whole={whole.get(entry.item.id)} doors={doors} near={near} />
      );
    case FEED_ENTRY.MANAGER_THREAD:
      return <ManagerThreadCard entry={entry} doors={doors} near={near} />;
    case FEED_ENTRY.AGENT_FAILED:
      return <AgentFailedCard entry={entry} doors={doors} />;
    default:
      return absurd(entry);
  }
}

const FeedSlot = memo(function FeedSlot({
  entry,
  whole,
  doors,
  onNear,
}: {
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;
  whole: ReadonlyMap<string, InboxItem>;
  doors: CardDoors;
  onNear: (() => void) | undefined;
}): React.JSX.Element {
  const [place, { near }] = useNearView();
  const [element, setElement] = useState<HTMLElement | null>(null);

  const placed = useCallback(
    (next: HTMLElement | null) => {
      place(next);
      setElement(next);
    },
    [place],
  );

  useViewedCard(element, entry.key);

  useEffect(() => {
    if (near) onNear?.();
  }, [near, onNear]);

  return (
    <div ref={placed} data-place-key={entry.key}>
      <FeedEntryCard entry={entry} whole={whole} doors={doors} near={near} />
    </div>
  );
});

/**
 * Where a feed with no card reaches the Manager threads older than those
 * held, as its last card does in a feed with cards, so a feed whose threads
 * all stand below the newest page of the account's, every workspace's,
 * still reads down to them.
 */
function OlderThreadsReach({ onNear }: { onNear: () => void }): React.JSX.Element {
  const [place, { near }] = useNearView();

  useEffect(() => {
    if (near) onNear();
  }, [near, onNear]);

  return <div ref={place} className="inbox-feed-older-reach" aria-hidden />;
}

function FeedCards({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="inbox-feed-cards flex min-w-0 flex-col gap-block-gap">{children}</div>;
}

/**
 * The Inbox's two sections: Needs you over New, each drawing the cards of
 * `drawn` it holds, in the feed's order. Needs you stands even while empty,
 * saying nothing waits on the reader, so New never reads as all there is;
 * New stands only while it holds a card.
 */
function InboxSections({
  drawn,
  needsYou,
  fresh,
  slot,
}: {
  drawn: readonly FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>[];
  needsYou: readonly FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>[];
  fresh: readonly FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>[];
  slot: (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => React.JSX.Element;
}): React.JSX.Element {
  const needing = new Set(needsYou.map((entry) => entry.key));
  const drawnNeeds = drawn.filter((entry) => needing.has(entry.key));
  const drawnFresh = drawn.filter((entry) => !needing.has(entry.key));
  const waiting = needsYou.filter((entry) => entry.need !== undefined).length;
  const unread = fresh.filter((entry) => entry.unread).length;

  return (
    <div className="inbox-feed-sections flex min-w-0 flex-col gap-section-gap">
      <ReplayUnmask>
        <GroupHeader
          look={GROUP_LOOK.SECTION}
          label={FEED_WORDS.NEEDS_YOU}
          count={waiting === 0 ? undefined : { value: waiting }}
        />
      </ReplayUnmask>
      {needsYou.length === 0 ? (
        <ReplayUnmask>
          <QuietWords>{INBOX_FEED_EMPTY.CAUGHT_UP_LINE}</QuietWords>
        </ReplayUnmask>
      ) : (
        <FeedCards>{drawnNeeds.map(slot)}</FeedCards>
      )}
      {fresh.length === 0 ? null : (
        <>
          <ReplayUnmask>
            <GroupHeader
              look={GROUP_LOOK.SECTION}
              label={FEED_WORDS.NEW}
              count={unread === 0 ? undefined : { value: unread }}
            />
          </ReplayUnmask>
          <FeedCards>{drawnFresh.map(slot)}</FeedCards>
        </>
      )}
    </div>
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

function CaughtUp({ onShow }: { onShow: (view: FeedView) => void }): React.JSX.Element {
  return (
    <InboxEmpty action={{ label: FEED_WORDS.SHOW_ALL, onClick: () => onShow(FEED_VIEW.ALL) }} />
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

/** The keys a feed laid as `order` and `laid` hold them drew in `view`: in the Inbox, Needs you's over New's; in All, every one. */
function laidKeysOf(order: readonly string[], laid: FeedLaid, view: FeedView): readonly string[] {
  if (view === FEED_VIEW.ALL) return order;
  const inSection = (section: string) => order.filter((key) => laid.sections.get(key) === section);

  return [...inSection(FEED_SECTION.NEEDS_YOU), ...inSection(FEED_SECTION.NEW)];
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

// Note that the replies that landed on each card since the feed laid it are told apart here, so a card outside the feed, as a thread drawn whole in its tab, counts none.
const FreshRepliesContext = createContext<ReadonlyMap<string, FeedFresh>>(NO_FRESH);

function useFreshReplies(key: string): FeedFresh | undefined {
  return useContext(FreshRepliesContext).get(key);
}

type PlaceNamed = (key: string, name: string | undefined) => void;

/** Where each card the feed draws tells the name of its place while it stands, so a pill that points at a card can name it. */
const PlaceNamesContext = createContext<PlaceNamed | undefined>(undefined);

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

function resolvedItems(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
): readonly InboxRow[] {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return [entry.item];
    case FEED_ENTRY.MANAGER_THREAD:
      return entry.asks.map(({ item }) => item);
    case FEED_ENTRY.AGENT_FAILED:
      return [];
    default:
      return absurd(entry);
  }
}

interface FeedTriage {
  readonly current: CurrentCard;
  readonly sheet: boolean;
  readonly onHideSheet: () => void;
}

function useFeedTriage({
  cards,
  lines,
  frame,
  shown,
  acts,
  viewReads,
  onFeedKeys,
}: {
  cards: readonly FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>[];
  lines: React.RefObject<HTMLDivElement | null>;
  frame: React.RefObject<HTMLDivElement | null>;
  shown: boolean;
  acts: FeedActs;
  viewReads: FeedViewReads;
  onFeedKeys: (() => void) | undefined;
}): FeedTriage {
  const [currentKey, setCurrentKey] = useState<string | undefined>(undefined);
  const [sheet, setSheet] = useState(false);
  const current = useCurrentCardStore(currentKey, frame);
  const resolve = useInboxResolver();
  const at = currentKey === undefined ? -1 : cards.findIndex((entry) => entry.key === currentKey);
  const stoodOn = cards[at];

  const standOn = (key: string | undefined) => {
    setCurrentKey(key);

    if (key === undefined) return;
    onFeedKeys?.();
    requestAnimationFrame(() => {
      const scroller = lines.current;
      const card = cardElement(scroller, key);

      if (scroller !== null && card !== undefined) topWithin(scroller, card, STOOD_ON_INSET);
    });
  };

  const step = (by: 1 | -1) => {
    const next = at === -1 ? 0 : Math.min(Math.max(at + by, 0), cards.length - 1);
    standOn(cards[next]?.key);
  };

  const resolveStoodOn = (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => {
    const open = resolvedItems(entry).filter((item) => item.status === INBOX_STATUS.OPEN);
    const closing = new Set(open.map((item) => item.id));

    if (entry.kind === FEED_ENTRY.MANAGER_THREAD) {
      readEntry({ ...entry, asks: entry.asks.filter(({ item }) => !closing.has(item.id)) }, acts);
    } else if (open.length === 0) {
      readEntry(entry, acts);
    }

    if (open.length > 0) resolve(open);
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

  const reply = (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) =>
    cardElement(lines.current, entry.key)
      ?.querySelector<HTMLElement>('textarea, [contenteditable="true"]')
      ?.focus();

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

// Note that the feed opens each time it comes to be shown, and when it is first drawn shown, so it is laid afresh as the reader comes to it, whatever stood in the window's session before.
function useOpenings(shown: boolean, onOpen: () => void): number {
  const [openings, setOpenings] = useState(0);

  const [was, setWas] = useState(() => {
    if (shown) onOpen();

    return shown;
  });

  if (shown !== was) {
    setWas(shown);

    if (shown) {
      onOpen();
      setOpenings((count) => count + 1);
    }
  }

  return openings;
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
  head?: ((actions: ReactNode) => ReactNode) | undefined;
  phone?: boolean | undefined;
  onViewThread?: ((viewed: ViewedThread) => void) | undefined;
  keysAside?: boolean | undefined;
  onFeedKeys?: (() => void) | undefined;
}

type FeedPlaces = Map<FeedView, KeptPlace>;

interface KeptAt {
  readonly list: FeedView;
  readonly place: KeptPlace;
}

/**
 * Where the reader stands once the feed is laid afresh under them: the card
 * at the top of their view if the fresh lay still has it, else the first card
 * below it that it has, else the top (`undefined`).
 */
function placeAfresh(
  place: KeptPlace | undefined,
  before: readonly { readonly key: string }[],
  after: readonly { readonly key: string }[],
): KeptPlace | undefined {
  const held = place?.held;

  if (place === undefined || held === undefined) return undefined;

  const standing = new Set(after.map((entry) => entry.key));

  const from = Math.max(
    0,
    before.findIndex((entry) => entry.key === held.key),
  );

  const kept = before.slice(from).find((entry) => standing.has(entry.key));

  if (kept === undefined) return undefined;

  return kept.key === held.key ? place : { top: place.top, held: { key: kept.key, offset: 0 } };
}

/**
 * What a holder's feed keeps for as long as the window stands, however
 * often it is drawn anew: where the reader stood in each list, the order its
 * cards were laid in, and the section each card was laid in. So the Inbox
 * stands as the reader left it, a card read meanwhile kept where it was,
 * until they come back to it, which lays it afresh at its top.
 */
interface FeedSession {
  readonly places: FeedPlaces;
  order: FeedOrder | undefined;
  laid: FeedLaid;
  /** How recent each card's thread was when the reader last saw it in view, so replies they saw point no pill at it. */
  readonly seen: Map<string, number>;
}

// Note that a session is the reader's own as well as the holder's, so an account signed in after another in the same window never stands in the first one's list.
const sessionsByReader = new Map<string | undefined, Map<string | undefined, FeedSession>>();

function holderSession(readerId: string | undefined, holderId: string | undefined): FeedSession {
  const byHolder = sessionsByReader.get(readerId) ?? new Map<string | undefined, FeedSession>();
  sessionsByReader.set(readerId, byHolder);
  const known = byHolder.get(holderId);

  if (known !== undefined) return known;

  const session: FeedSession = {
    places: new Map(),
    order: undefined,
    laid: FEED_NOTHING_LAID,
    seen: new Map(),
  };

  byHolder.set(holderId, session);

  return session;
}

export function InboxFeed(props: InboxFeedProps): React.JSX.Element {
  const [layings, setLayings] = useState(0);
  const holderId = props.managerId ?? props.workspaceId;
  const session = holderSession(props.tasks.me, holderId);

  const forget = useCallback(
    (laid: FeedLaid) => {
      session.order = undefined;
      session.laid = laid;
      session.places.clear();
      session.seen.clear();
    },
    [session],
  );

  const layAfresh = useCallback(
    (laid: FeedLaid, kept?: KeptAt) => {
      forget(laid);

      if (kept !== undefined) session.places.set(kept.list, kept.place);
      setLayings((count) => count + 1);
    },
    [forget, session],
  );

  const bringUpToDate = useCallback(() => layAfresh(FEED_NOTHING_LAID), [layAfresh]);
  const openings = useOpenings(props.shown, () => forget(FEED_NOTHING_LAID));

  // Note that the feed holds still while the reader looks at it and lays itself afresh as they come back, as Slack's Unreads do: opened, the Inbox pressed while it stands (the account's own feed alone; a Manager's is laid afresh from its own head), or the window or tab regained, which keeps the reader's place (`OpenedFeed`).
  useInboxFeedAsked(props.managerId === undefined && props.shown ? bringUpToDate : undefined);

  // Note that another holder's feed is another feed, never one opening of this one, and a feed laid afresh is drawn anew.
  return (
    <Fragment key={props.tasks.me}>
      <Fragment key={holderId}>
        <Fragment key={openings}>
          <OpenedFeed
            key={layings}
            {...props}
            session={session}
            onBringUpToDate={bringUpToDate}
            onLayAfresh={layAfresh}
          />
        </Fragment>
      </Fragment>
    </Fragment>
  );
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
  phone = false,
  onViewThread,
  shown,
  keysAside = false,
  onFeedKeys,
  session,
  onBringUpToDate,
  onLayAfresh,
}: InboxFeedProps & {
  session: FeedSession;
  onBringUpToDate: () => void;
  onLayAfresh: (laid: FeedLaid, kept?: KeptAt) => void;
}): React.JSX.Element {
  const { places } = session;
  const now = useMinute();
  const readerId = tasks.me;

  const {
    threads,
    pending: threadsPending,
    older: olderThreads,
    olderFailed,
  } = useFeedThreads(readerId, workspaceId);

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
    () => inboxFeedEntries({ groups, threads, agents: failed, readerId, now, managerId }),
    [groups, threads, failed, readerId, now, managerId],
  );

  const landed = !reading && !threadsPending;
  // Note that the order is held from the first card drawn, and from the session's where this window laid the feed before, so threads that land after cards stand are laid among them by their time and move none of them.
  const ordered = useMemo(() => feedOrder(session.order, entries), [entries, session]);

  const [list, chooseList] = useKept(KEPT_VIEW, FEED_VIEW.INBOX);
  const focusKey = focus === undefined ? undefined : entryHolding(ordered.entries, focus)?.key;

  const laidOut = useMemo(
    () => feedLay(ordered.entries, session.laid, focusKey),
    [ordered, session, focusKey],
  );

  // Note that only a feed whose reads all landed lays its sections down for the next opening, so a read still on its way never drops a thread from them; the order keeps a thread whose read is on its way at its place (`feedOrder`).
  useLayoutEffect(() => {
    session.order = ordered.order;

    if (landed) session.laid = laidOut.laid;
  });

  const inbox = list === FEED_VIEW.INBOX;

  const cards = useMemo(
    () => (inbox ? [...laidOut.needsYou, ...laidOut.fresh] : ordered.entries),
    [inbox, laidOut, ordered],
  );

  // Note that coming back to the window lays the feed afresh without losing the reader's place, which is not the top as it is on opening the Inbox.
  const comeBack = () => {
    const afresh = feedOrder(undefined, entries).entries;
    const laidAfresh = feedLay(afresh, FEED_NOTHING_LAID, focusKey);
    const after = inbox ? [...laidAfresh.needsYou, ...laidAfresh.fresh] : afresh;
    const place = placeAfresh(places.get(list), cards, after);

    onLayAfresh(FEED_NOTHING_LAID, place === undefined ? undefined : { list, place });
  };

  useWindowReturned(shown ? comeBack : undefined);

  const unread = feedUnreadCount(ordered.entries);
  const counted = feedInboxCount(ordered.entries);
  const [paged, setPaged] = useState(FEED_PAGE);
  const focusAt = focusKey === undefined ? -1 : cards.findIndex((entry) => entry.key === focusKey);
  // Note that a list stands where the reader last left it, once every read landed, unless a link asks for a card of its own.
  const [opened, setOpened] = useState(() => (focus === undefined ? places.get(list) : undefined));
  const from = landed && focusKey === undefined ? opened : undefined;
  const fromKey = from?.held?.key;
  const fromAt = fromKey === undefined ? -1 : cards.findIndex((entry) => entry.key === fromKey);
  const reach = Math.max(focusAt, fromAt) + 1;

  if (reach > paged) setPaged(reach);
  const drawn = cards.slice(0, Math.max(paged, reach));
  const nextPage = useCallback(() => setPaged((count) => count + FEED_PAGE), []);

  const showList = (next: FeedView) => {
    // Note that a list never left opens at its top, each switch its own place to stand, so a second such list is not taken for the first.
    setOpened(places.get(next) ?? { held: undefined, top: 0 });
    chooseList(next);
  };

  const markAll = () => {
    const rows = ordered.entries.flatMap((entry) =>
      entry.kind === FEED_ENTRY.TASK_THREAD
        ? [entry.item]
        : entry.kind === FEED_ENTRY.MANAGER_THREAD
          ? entry.asks.map(({ item }) => item)
          : [],
    );

    // Note that a refused mark brings the list up to date, so the threads it laid aside while their reads were on their way come back as they stand.
    (managerId === undefined ? marks.onMarkAll : marks.onMarkEach)(rows, onBringUpToDate);

    for (const entry of ordered.entries) {
      if (entry.kind !== FEED_ENTRY.TASK_THREAD && entry.unread) readEntry(entry, acts);

      if (entry.kind === FEED_ENTRY.TASK_THREAD && entry.due) {
        void marks.onRemind(entry.item, null, { quiet: true });
      }
    }

    // Note that the list is laid afresh as read at once, since the marks land only as the reads come back.
    onLayAfresh(feedLaidRead(ordered.entries));
  };

  const listSwitch = (
    <ReplayUnmask>
      <ChoiceBar
        label={FEED_WORDS.LIST}
        items={[
          {
            value: FEED_VIEW.INBOX,
            label: FEED_WORDS.INBOX,
            count: counted === 0 ? undefined : String(counted),
          },
          { value: FEED_VIEW.ALL, label: FEED_WORDS.ALL },
        ]}
        value={list}
        look={CHOICE_BAR_LOOK.SEGMENTED}
        size={CHOICE_BAR_SIZE.COMPACT}
        stretch={phone}
        onChange={showList}
      />
    </ReplayUnmask>
  );

  const headActions = (
    <>
      {phone ? null : listSwitch}
      <Tooltip label={MARK_ALL_READ}>
        <IconButton
          icon={<CheckCheckIcon />}
          label={MARK_ALL_READ}
          size={BUTTON_SIZE.COMPACT}
          disabled={unread === 0}
          onClick={markAll}
        />
      </Tooltip>
    </>
  );

  const doors: CardDoors = useMemo(
    () => ({ tasks, agents, acts, onViewThread }),
    [tasks, agents, acts, onViewThread],
  );

  const stream = useRef<HTMLDivElement>(null);

  const byKey = useMemo(
    () => new Map(ordered.entries.map((entry) => [entry.key, entry] as const)),
    [ordered.entries],
  );

  const [newLines] = useState(newLineHolds);
  const [reminders] = useState(heldReminders);
  const [shownReplies] = useState(shownHolds);

  const viewReads = useFeedViewReads({
    root: stream,
    shown,
    activityOf: (key) => byKey.get(key)?.activityAt,
    onView: (key) => {
      const entry = byKey.get(key);

      if (entry?.unread === true) readSeen(entry, READ_BY.VIEW, acts, undefined);
    },
  });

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

  // Note that a changed card the feed has yet to draw, past its page, stands below every card it draws, so it is pointed at below without a place to measure.
  const { changed, undrawn } = useMemo(() => {
    const drawing = new Set(drawn.map((entry) => entry.key));

    const unseen = cards.flatMap((entry) => {
      const seenAt = session.seen.get(entry.key) ?? Number.NEGATIVE_INFINITY;

      return fresh.has(entry.key) && entry.activityAt > seenAt ? [entry.key] : [];
    });

    return {
      changed: unseen.filter((key) => drawing.has(key)),
      undrawn: unseen.filter((key) => !drawing.has(key)),
    };
  }, [cards, drawn, fresh, session, seenTick]);

  const onSeen = useCallback(
    (key: string) => {
      const at = byKey.get(key)?.activityAt;

      if (at === undefined) return;
      session.seen.set(key, at);
      setSeenTick((tick) => tick + 1);
    },
    [byKey, session],
  );

  const [placeNames, setPlaceNames] = useState<ReadonlyMap<string, string>>(() => new Map());

  const placeNamed: PlaceNamed = useCallback(
    (key, name) =>
      setPlaceNames((was) => {
        if (was.get(key) === name) return was;
        const next = new Map(was);

        if (name === undefined) next.delete(key);
        else next.set(key, name);

        return next;
      }),
    [],
  );

  const around = useChangedAround({ scroller: stream, changed, onSeen });
  const below = useMemo(() => [...around.below, ...undrawn], [around.below, undrawn]);

  const repliesTo = (keys: readonly string[]): number =>
    keys.reduce((sum, key) => sum + (fresh.get(key)?.count ?? 0), 0);

  const moreIn = (keys: readonly string[]): boolean =>
    keys.some((key) => fresh.get(key)?.more === true);

  const showChanged = (key: string | undefined) => {
    if (key === undefined) return;
    const at = cards.findIndex((entry) => entry.key === key);

    if (at >= drawn.length) setPaged(at + 1);
    around.onShow(key);
  };

  const feedFrame = useRef<HTMLDivElement>(null);
  const focused = useRef<string | undefined>(undefined);
  const centering = useRef(false);
  const drawnKeys = useMemo(() => drawn.map((entry) => entry.key), [drawn]);

  const landedKeys = useRef<readonly string[] | undefined>(
    session.order === undefined ? undefined : laidKeysOf(session.order.keys, session.laid, list),
  );

  // Note that while a read is on its way the keys counted for New stand as they were drawn once every read landed, so a thread the feed laid, read again as the reader comes back, takes its place rather than landing above them as new.
  const countedKeys = landed ? drawnKeys : (landedKeys.current ?? drawnKeys);

  useLayoutEffect(() => {
    if (landed) landedKeys.current = drawnKeys;
  });

  const newAbove = useNewAbove({
    scroller: stream,
    keys: countedKeys,
    narrowing: list,
    holding: centering,
    // Note that a place is kept only once every read landed, so the feed's top while it reads is never kept over the reader's.
    keeping: {
      from,
      onKeep: (place) => {
        if (landed) places.set(list, place);
      },
    },
  });

  const triage = useFeedTriage({
    cards,
    lines: stream,
    frame: feedFrame,
    shown,
    acts,
    viewReads,
    onFeedKeys,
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

      if (card === undefined) return;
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

  // Note that a feed laid before waits for every read before it draws, so a thread whose read lands late takes its laid place rather than landing above the reader as new.
  const waiting = !landed && cards.length === 0;
  const lastDrawn = drawn.at(-1)?.key;

  const slot = (entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>) => (
    <FeedSlot
      key={entry.key}
      entry={entry}
      whole={whole}
      doors={doors}
      onNear={
        entry.key !== lastDrawn ? undefined : drawn.length < cards.length ? nextPage : olderThreads
      }
    />
  );

  return (
    <div className="inbox-feed flex min-h-0 min-w-0 flex-1 flex-col" data-inbox-feed="">
      {head === undefined ? (
        <div className="inbox-feed-head flex flex-none justify-center px-list-inset pt-list-inset pb-tight-gap">
          <div className="flex w-full max-w-page-measure items-center justify-end gap-control-gap">
            {headActions}
          </div>
        </div>
      ) : (
        head(headActions)
      )}
      <div ref={feedFrame} className="inbox-feed-frame relative flex min-h-0 flex-1 flex-col">
        {around.above[0] === undefined ? (
          <NewItemsPill toward={NEW_ITEMS_TOWARD.UP} {...newAbove} />
        ) : (
          // Note that threads landed above count with the replies there, and the pill goes to the nearest reply first, then to the top once that is seen.
          <NewItemsPill
            toward={NEW_ITEMS_TOWARD.UP}
            count={repliesTo(around.above) + newAbove.count}
            more={moreIn(around.above)}
            subject={placeNames.get(around.above[0])}
            onShow={() => showChanged(around.above[0])}
          />
        )}
        {below[0] === undefined ? null : (
          <NewItemsPill
            toward={NEW_ITEMS_TOWARD.DOWN}
            count={repliesTo(below)}
            more={moreIn(below)}
            subject={placeNames.get(below[0])}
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
            className={`mx-auto flex min-h-full w-full max-w-page-measure flex-col px-list-inset pb-list-inset ${head === undefined ? "" : "pt-section-gap"}`}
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
            {phone ? <div className="flex pb-section-gap">{listSwitch}</div> : null}
            {waiting && !readFailed ? (
              <InboxFeedSkeleton />
            ) : cards.length === 0 ? (
              readFailed ? null : (
                <>
                  {inbox ? (
                    <CaughtUp onShow={showList} />
                  ) : (
                    <InboxEmpty>{INBOX_FEED_EMPTY.NOTHING}</InboxEmpty>
                  )}
                  {landed && olderThreads !== undefined && !olderFailed ? (
                    <OlderThreadsReach onNear={olderThreads} />
                  ) : null}
                </>
              )
            ) : (
              <FeedViewReadsProvider value={viewReads}>
                <NewLinesContext.Provider value={newLines}>
                  <HeldRemindersContext.Provider value={reminders}>
                    <ShownRepliesContext.Provider value={shownReplies}>
                      <CurrentCardContext.Provider value={triage.current}>
                        <KeysAsideContext.Provider value={keysAside}>
                          <FreshRepliesContext.Provider value={fresh}>
                            <PlaceNamesContext.Provider value={placeNamed}>
                              {inbox ? (
                                <InboxSections
                                  drawn={drawn}
                                  needsYou={laidOut.needsYou}
                                  fresh={laidOut.fresh}
                                  slot={slot}
                                />
                              ) : (
                                <FeedCards>{drawn.map(slot)}</FeedCards>
                              )}
                            </PlaceNamesContext.Provider>
                          </FreshRepliesContext.Provider>
                        </KeysAsideContext.Provider>
                      </CurrentCardContext.Provider>
                    </ShownRepliesContext.Provider>
                  </HeldRemindersContext.Provider>
                </NewLinesContext.Provider>
              </FeedViewReadsProvider>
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
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  focus?: string | undefined;
  keysAside: boolean;
  onFeedKeys: () => void;
  inbox: Pick<HeldTaskInboxControl, "board" | "reading">;
  holder: InboxAnyHolder;
  managerId: string;
  workspaceId: string;
  shown: boolean;
}): React.JSX.Element {
  const { open, settled } = inbox.board;
  const marks = useInboxReadMarks({ workspaceId, readerId: tasks.me });

  const groups = useManagerFeedGroups(holder, open, settled);

  const whole = useMemo(
    () => new Map([...open, ...settled].map((item) => [item.id, item])),
    [open, settled],
  );

  return (
    <InboxFeed
      tasks={tasks}
      agents={agents}
      groups={groups}
      whole={whole}
      marks={marks}
      reading={inbox.reading}
      shown={shown}
      managerId={managerId}
      focus={focus}
      keysAside={keysAside}
      onFeedKeys={onFeedKeys}
    />
  );
}
