/**
 * inbox-feed.tsx -- the Inbox as one feed of cards, as Slack's Threads lists a member's threads: every thread the reader is in, one card each, newest activity first, each read, answered, and replied to in place.
 *
 * Behind `EXPERIMENT.INBOX_FEED`, the window's Inbox (`desktop-inbox.tsx`)
 * and a Manager's page's Inbox tab draw this in place of their list. What
 * it lists, in what order, and what reads unread are the shared model's
 * (`@repo/features/inbox-feed-model`), which the iPhone's feed reads too:
 *
 * - A task agent's Inbox thread: a card holding its first message, "N
 *   earlier replies" folding the rest, a New rule
 *   (the chat's amber `NewMessagesRule`) before the newest reply someone else
 *   wrote while it is unread, its latest
 *   three replies, and under them the Inbox's own box (`InboxAnswerBox`) over
 *   the item's agent, an open ask waiting on the reader standing inside it.
 * - A Manager's chat thread: its root, its latest replies as the threads read
 *   carries them, each member's answer to an ask of it laid in as their own
 *   message where it was written, so what the reader sent stands where they
 *   sent it, New before the first reply someone else wrote past the
 *   reader's mark of it, and the thread's own box (`ManagerThreadBox`), an
 *   ask of the thread waiting on the reader standing in it as the chat's
 *   thread holds one. Its earlier replies fold under a press that opens the
 *   thread in its chat, since the read carries only the latest.
 * - An agent the reader started that failed, a card of its own read by the
 *   reader's agent read mark.
 *
 * Each card's head names its place, the task or the Manager, which opens it
 * (`FeedCard`), and nothing else, so a message's bar never meets an act of
 * the head's. Each message offers what a chat message offers that acts on it
 * (`FeedMessage`, `useMessageActions`): Reply in thread, which opens where
 * the Inbox's row opens, the task or the Manager's chat thread; Copy link;
 * and Mark as unread, a Manager's moving the thread's mark back to it
 * (`agents.markRead` with `thread`), a task thread's marking its whole item
 * unread. A card is read as the reader views it, half of it on screen for a
 * second in a focused window (`useFeedViewReads`), as Slack's Threads reads
 * one: what of it is unread, and its reminder come due, let go
 * (`feedEntryRead`), never its open ask nor a reminder still ahead. A card
 * marked unread while it stands on screen stays so until it leaves the
 * screen and is viewed again. Opening a place and Mark all as read read it
 * too, and acknowledge a notice of the reader's; a reply or an answer
 * leaves it read, as the service keeps the reader's own words read for
 * them.
 *
 * The order holds while the feed stands: a card read or written on in place
 * keeps its place until the Inbox is opened again, and a card new to the
 * feed, or whose reminder came due, stands first (`feedOrder`). So do a
 * card's replies: a reply landing adds under those it drew, folding none
 * away above it (`@repo/features/shown-replies-model`). The head's
 * switch narrows it to what needs the reader (Needs you, which it opens on,
 * the sidebar's count) or what is unread, keeping a card read or answered
 * while the list stands, and the window keeps the list last chosen
 * (`feedListed`, `KEPT_LIST`). Only the newest page of Manager threads is held
 * (`MANAGER_THREADS_PAGE`); older ones are not paged.
 *
 * A reader in hundreds of threads would freeze the window were every card
 * drawn at once, each with a live box, so the feed draws its cards a page at
 * a time (`FEED_PAGE`), the next as the last drawn comes within a screenful
 * of the screen, and a card's box only while the card stands near the screen
 * (`@repo/ui`'s `useNearView`). The switch's counts and Mark all as read still
 * read every card the feed holds, drawn or not, and a card a link asks for
 * is drawn however far down it stands.
 *
 * A card that lands above a reader scrolled down the feed, new to it or
 * moved first by its reminder, leaves the card they read where it stood,
 * whatever the cards above it draw as they come near, and "↑ N new" floats
 * over the feed's top until they go up (`@repo/ui`'s `useNewAbove`); a
 * reader at the top sees it land there.
 */

import type { ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND, type Entity } from "@repo/features/entity-kind";
import { type HeldReminders, heldReminders } from "@repo/features/held-reminder-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT, type InboxDraft } from "@repo/features/inbox-draft";
import {
  earlierRepliesWords,
  FEED_ENTRY,
  FEED_LIST,
  FEED_NEED_WORDS,
  type FeedAgentFailed,
  type FeedEntry,
  type FeedList,
  type FeedManagerThread,
  type FeedOrder,
  type FeedTaskThread,
  feedEntryRead,
  feedListed,
  feedNeedsYouCount,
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
  IconButton,
  NEW_ITEMS_TOWARD,
  NewItemsPill,
  NewMessagesRule,
  QuietWords,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
  TEXT_BUTTON_TONE,
  TextButton,
  Tooltip,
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
import { keptKey, useKept } from "../use-kept.js";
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

/** What the feed says, wherever it says it. */
export const FEED_WORDS = {
  LIST: "Show",
  NEEDS_YOU: "Needs you",
  UNREAD: "Unread",
  ALL: "All",
  AGENT_FAILED: "Agent failed",
  NOTHING: "Nothing here.",
  NOTHING_UNREAD: "Nothing unread.",
  CAUGHT_UP: "You're all caught up",
  CAUGHT_UP_LINE: "Nothing is waiting on you.",
  SHOW_ALL: "Show all",
  READING: "Reading your inbox…",
} as const;

/** Show unread, with how many cards are unread. */
function showUnreadWords(count: number): string {
  return `Show unread (${count})`;
}

/** The list the reader last chose, kept for this window's next opening; Needs you until they choose. */
const KEPT_LIST = keptKey(
  "app.inboxList",
  Schema.fromJsonString(Schema.Literals(Object.values(FEED_LIST))),
);

/** How many of a thread's latest replies its card shows, as many as the threads read carries of a Manager's. */
const LATEST_REPLIES = MANAGER_THREAD_REPLIES_SHOWN;

/** The reader's input that scrolls the feed, which ends the hold on the card a link asked for. */
const READER_SCROLLS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/** How many cards the feed draws at first, and how many more each time the last drawn comes near the screen. */
const FEED_PAGE = 20;

/** No message of an item's thread, for an item read without its thread. */
const NO_MESSAGES: readonly InboxMessage[] = [];

/** The cards the feed's skeleton draws while it is read, each by its place's width and its messages' lines: a thread's root and a reply, and an agent's word alone. */
const FEED_SKELETON_CARDS = [
  { place: "120px", messages: [["92%", "64%"], ["48%"]] },
  { place: "96px", messages: [["72%"]] },
  { place: "140px", messages: [["88%", "40%"], ["56%"]] },
] as const;

/** How wide a skeleton's sender's name and time stand. */
const SKELETON_NAME = "112px";
const SKELETON_TIME = "40px";

/** Where a card's reads go: the Inbox's marks for an item, and an agent's read mark for a Manager's thread or an agent. */
interface FeedActs {
  readonly marks: InboxReadMarks;
  readonly markAgent: (input: {
    readonly agentId: string;
    readonly readMark: (typeof READ_MARK)[keyof typeof READ_MARK];
    readonly unreadFrom?: { readonly messageId: string; readonly sentAt: number };
    readonly thread?: string;
  }) => void;
  /** Lets go of an item's reminder that came due at `dueAt`, as reading its card does, leaving one set again since. */
  readonly letGo: (itemId: string, dueAt: number) => void;
  /** Sets the reader's one reminder on a Manager's chat thread on its message `messageId`, or removes it where `until` is null. */
  readonly remindThread: (input: {
    readonly agentId: string;
    readonly thread: string;
    readonly until: number | null;
    readonly messageId?: string;
  }) => void;
}

/** The acts the feed reads through, each on its act's mutation. */
function useFeedActs(marks: InboxReadMarks): FeedActs {
  const { mutate: markAgent } = useMutation(actMutation(ACT_KIND.AGENTS_MARK_READ));
  const { mutate: remindThread } = useMutation(actMutation(ACT_KIND.AGENTS_REMIND_THREAD));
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

/** How an entry is read: by the reader viewing it, which reads it alone, or by their hand (opening its place, Mark all as read), which acknowledges a notice of theirs too, as marking it read in the Inbox does (`settledOnRead`). */
const READ_BY = {
  VIEW: "view",
  HAND: "hand",
} as const;

type ReadBy = (typeof READ_BY)[keyof typeof READ_BY];

/** Whether an item's box holds words or files the reader has not sent; none where the card holds no box to say, as one drawn away from the window's Inbox. */
type ItemDrafted = ((item: InboxRow) => boolean) | undefined;

/** Whether a draft holds anything the reader would lose, as opening a thread in the Inbox weighs it (`useNodOnOpen`). */
function holdsDraft(draft: InboxDraft): boolean {
  return draft.note.trim() !== "" || draft.attachments.length > 0;
}

/**
 * Reads items as `by` reads them. By view, each unread one is marked read
 * alone. By hand, each is marked read and the reader's notices among them
 * acknowledged (`onMarkEach`), an already read one too, since viewing its
 * card may have read it without acknowledging it; but a notice whose box
 * holds a draft stays open, as opening it in the Inbox leaves it, marked
 * read alone. Where drafts are not known (`drafted`), only the unread are
 * settled, as before reading by view.
 */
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

/**
 * Reads an entry as `by` reads it, as the feed model says reading it moves
 * (`feedEntryRead`): its mark, its items, and each item's reminder come
 * due, let go as Slack's Threads settles a reminder seen, since an item
 * keeps no mark to read it past. Note that it settles nothing else: an
 * open ask stands until it is answered, a reminder still ahead stands, and
 * read by view, a notice stands until it is acknowledged.
 */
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

  // Note that each names when its reminder came due, so a reminder set again since, on another device or while this one was offline, stands.
  for (const { item, dueAt } of dueItems) acts.letGo(item.id, dueAt);
}

/**
 * Removes an entry's reminders that came due, as the reader's Remove
 * reminder does from its card: its item's, or a Manager thread's own and
 * its asks'. Note that it reads nothing, and that only a reminder that came
 * due goes, so one still ahead stands. The thread's own is weighed at the
 * minute the feed drew the entry by (`now`), the one its asks were weighed
 * at, so a press between two of its minutes removes what the card showed.
 */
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

/** The act that removes an entry's reminders come due from its card (`removeDue`); none where none came due. */
function removeDueOf(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  acts: FeedActs,
  now: number,
): (() => void) | undefined {
  if (!entry.due) return undefined;

  return () => removeDue(entry, acts, now);
}

/** Reads an entry as opening its place or Mark all as read does (`readSeen`), a notice whose box holds a draft kept open (`drafted`). */
function readEntry(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  acts: FeedActs,
  drafted?: ItemDrafted,
): void {
  readSeen(entry, READ_BY.HAND, acts, drafted);
}

/** The fold over a thread's earlier replies, lined up with the messages' words. */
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

/** The New rule over the first reply new to the reader, the chat's own amber line. */
function NewRule({ lands = false }: { lands?: boolean | undefined }): React.JSX.Element {
  const rule = <NewMessagesRule />;

  // Note that a thread drawn whole in its own log opens on its New rule rather than its end, so the reader starts on the first unread words.
  return lands ? <ConversationLanding>{rule}</ConversationLanding> : rule;
}

/** Whether a message of an item's thread is someone else's than the reader's. */
function othersItemMessage(message: InboxMessage, readerId: string | undefined): boolean {
  return message.author === INBOX_MESSAGE_AUTHOR.AGENT || message.member?.userId !== readerId;
}

/** An item's message as New weighs it (`@repo/features/new-line-model`). */
function itemLineMessage(message: InboxMessage, readerId: string | undefined): NewLineMessage {
  return { id: message.id, at: message.createdAt, own: !othersItemMessage(message, readerId) };
}

/** A Manager thread's message as New weighs it. */
function threadLineMessage(
  message: ManagerThreadMessage,
  readerId: string | undefined,
): NewLineMessage {
  return { id: message.id, at: message.createdAt, own: message.authorUserId === readerId };
}

/** The New lines the feed holds while it stays open, by its cards' keys; none outside a feed, where a thread holds its own. */
const NewLinesContext = createContext<NewLineHolds | undefined>(undefined);

/** The reminders come due the feed's cards hold while it stays open, by their threads' keys; none outside a feed, where a thread draws what stands. */
const HeldRemindersContext = createContext<HeldReminders | undefined>(undefined);

/**
 * The reminder come due the thread of `key` marks only because the feed
 * held it as the thread stood `ready` for the reader, once viewing it let
 * that go and nothing of its reminder stands (`fresh`, `standing`), so the
 * line saying it does not drop out from under the reader
 * (`@repo/features/held-reminder-model`); none outside a feed.
 */
function useHeldReminder(
  key: string,
  ready: boolean,
  fresh: MessageReminder | undefined,
  standing: boolean,
): MessageReminder | undefined {
  const feed = useContext(HeldRemindersContext);

  return feed?.held(key, ready, fresh, standing);
}

/** `reminding`, marked as the held reminder (`useHeldReminder`) marks the message `messageId`, as a mark alone: no ×, and the menu offering what it offers with no reminder standing. */
function withHeld(
  reminding: MessageReminding,
  messageId: string,
  held: MessageReminder | undefined,
): MessageReminding {
  return held?.messageId === messageId
    ? { ...reminding, reminded: true, remindedAt: held.at }
    : reminding;
}

/** Lets go of the reminder the feed holds for the thread of `key`, as the reader setting or removing one on it does, since what they did is what stands. */
function useReminderLetGo(key: string): () => void {
  const feed = useContext(HeldRemindersContext);

  return () => feed?.letGo(key);
}

/** `act`, letting go first (`useReminderLetGo`); none where it is none. */
function lettingGo(letGo: () => void, act: (() => void) | undefined): (() => void) | undefined {
  return act === undefined
    ? undefined
    : () => {
        letGo();
        act();
      };
}

/** The replies the feed's cards hold while it stays open, by their cards' keys; none outside a feed, where a thread draws its latest. */
const ShownRepliesContext = createContext<ShownHolds | undefined>(undefined);

/**
 * The replies a card of `key` draws of `replies`: the latest
 * `LATEST_REPLIES` until it is `ready` for the reader, then those it drew
 * and every one landing after them while the feed stays open
 * (`@repo/features/shown-replies-model`), so a reply landing folds none
 * away above it; the latest alone outside a feed.
 */
function useShownReplies<Reply extends ShownReply>(
  key: string,
  ready: boolean,
  replies: readonly Reply[],
  /** Whether the read carries only the thread's latest replies, as the Manager threads read does, rather than every one. */
  partial: boolean,
): readonly Reply[] {
  const feed = useContext(ShownRepliesContext);

  return feed === undefined
    ? replies.slice(-LATEST_REPLIES)
    : feed.shown(key, ready, replies, { count: LATEST_REPLIES, partial });
}

/**
 * Where New stands in the thread of `key`: where it stood the first time the
 * thread was `ready` for the reader to see, held by the feed while it stays
 * open, or by the thread itself where it is drawn on its own, as its tab;
 * `fresh` until then (`@repo/features/new-line-model`). Note that the reader's
 * mark moving as they view or open the thread leaves it, and a reply landing
 * meanwhile stands under it, as Slack's New line stands.
 */
function useNewLine(key: string, ready: boolean, fresh: NewLine): NewLine {
  const feed = useContext(NewLinesContext);
  const [own] = useState(newLineHolds);

  return (feed ?? own).line(key, ready, fresh);
}

/** What a task thread's card reads off its task and agent. */
function useItemPlace(holder: InboxAnyHolder, tasks: TasksControl): string {
  const task = useNamedTask(holderTask(holder)?.id, tasks.typedNames);

  return task?.name ?? holderName(holder);
}

/**
 * The mark a card's place leads its chip with, as a mention of the same
 * place leads with it (`entity-mark.tsx`): a task's status, an agent's
 * harness, or a Manager's face.
 */
function PlaceMark({ entity, name }: { entity: Entity; name: string }): ReactNode {
  const known = useKnownNames();

  // Note that only a person's mark reads the workspace its link names, and a card's place is never a person.
  return entityMark(entity, { name, known, workspace: "", tiles: undefined, standing: undefined });
}

/** The entity a task thread's card stands in: its task, else the agent that posted it, a taskless Manager's say. */
function holderEntity(holder: InboxAnyHolder, agentId: string): Entity {
  const task = holderTask(holder);

  return task === undefined
    ? { kind: ENTITY_KIND.AGENT, agentId }
    : { kind: ENTITY_KIND.PLAN, taskId: task.id };
}

/** An agent as the task list lists it, as its name in a card names it (`lineSubject`), the agent itself kept beside, so a Manager hangs its own card (`ManagerCard`). */
function listedSubject(
  agent: ListedAgent,
  models: AgentsControl["models"],
  readerId: string | undefined,
): AgentSubject {
  return { ...lineSubject(agent, models, readerId), agent };
}

/** What a line of an item's thread in its card is: a message the item holds, or one of the reader's replies the window holds until the item does, on its way or not delivered. */
const ITEM_LINE = {
  HELD: "held",
  SENDING: "sending",
  UNDELIVERED: "undelivered",
} as const;

type ItemLine =
  | { readonly kind: typeof ITEM_LINE.HELD; readonly message: InboxMessage }
  | { readonly kind: typeof ITEM_LINE.SENDING; readonly reply: PendingInboxReply }
  | { readonly kind: typeof ITEM_LINE.UNDELIVERED; readonly reply: UndeliveredReply };

/**
 * One line of an item's thread in its card: a message the item holds, or a
 * reply of the reader's on its way or not delivered, drawn as the message
 * it becomes is, under the reader's face and name at the same indent, with
 * "Sending" or "Not delivered" where its time will stand, so nothing moves
 * as it lands.
 */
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
  /** The reader as their own replies name them; none where nothing names them. */
  reader: MessageAuthor | undefined;
  /** The item's reply controller, which a reply not delivered is retried, edited, and deleted through. */
  inbox: TaskInboxControl | undefined;
  agent: ItemWriter;
  images: InboxImageReads;
  under?: ReactNode;
  onView: (() => void) | undefined;
  onMarkUnread: () => void;
  /** A held message's reminder offer and mark, by its id; a reply still on its way takes none. */
  reminding: (messageId: string) => MessageReminding;
}): ReactNode {
  if (line.kind !== ITEM_LINE.HELD) {
    // Note that a reply held by the window is drawn by the row every channel-drawn thread draws one with, which stands it as its landed message will stand.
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

/** The later changed of two reads of one item, by its revision, then its last change; either where the other is none. */
function newerItem(
  one: InboxItem | undefined,
  other: InboxItem | undefined,
): InboxItem | undefined {
  if (one === undefined || other === undefined) return one ?? other;

  if (one.revision !== other.revision) return one.revision > other.revision ? one : other;

  return other.updatedAt > one.updatedAt ? other : one;
}

/** What every card is handed. */
interface CardDoors {
  readonly tasks: TasksControl;
  readonly agents: AgentsControl;
  readonly acts: FeedActs;
  /** Opens a thread beside the feed (`InboxFeedProps.onViewThread`); none opens it where its card's place opens. */
  readonly onViewThread: ((viewed: ViewedThread) => void) | undefined;
}

/** A thread View thread opens beside the feed: its tab, and whether it was unread as it opened, which its New stands by. */
export interface ViewedThread {
  readonly tab: InboxThreadStripTab | ThreadStripTab;
  readonly unread: boolean;
  /** A Manager's thread's mark as its card was pressed open, which the press reads, and its tab's New stands by (`ManagerThreadTab`'s `opened`); none for an Inbox thread. */
  readonly mark?: NewLineMark | undefined;
}

/** What an item's reply controller reads: the account's feed of the item's holder, its task's, or its agent's on no task. */
function itemInboxInput(
  held: ItemHeld,
  readerId: string | undefined,
  agents: AgentsControl,
): Parameters<typeof useTaskInbox>[0] {
  const task = holderTask(held.holder);

  // Note that the thread reads its item off the account's feed, as the Inbox's list does, so it opens no read of its task's own.
  return {
    taskId: task?.id,
    agentId: task === undefined ? held.agentId : undefined,
    shown: false,
    waiting: false,
    readerId,
    agents,
  };
}

/** What holds an item, which its reply controller reads by: its holder, and the agent that posted it. */
interface ItemHeld {
  readonly holder: InboxAnyHolder;
  readonly agentId: string;
}

/**
 * Each Inbox item's one reply controller, held beside the feed while a card
 * near the screen or a tab draws its box, or a reply of the item's is on
 * its way, which its card and its tab beside the feed both
 * write through, whichever stands first and however either comes and goes:
 * so an item has one queue of replies wherever they are written, a reply
 * sent in the tab waiting behind one sent on the card, and staying Not
 * delivered behind it if that one does not go (`use-task-inbox.ts`). Each
 * card and tab claims its item while it stands, and hears its own item's
 * controller alone.
 */
interface ItemInboxes {
  readonly get: (itemId: string) => TaskInboxControl | undefined;
  readonly set: (itemId: string, control: TaskInboxControl) => void;
  /** Lets go of an item's controller, where it is still the one held. */
  readonly letGo: (itemId: string, control: TaskInboxControl) => void;
  /** Hears each change of one item's controller. */
  readonly subscribe: (itemId: string, heard: () => void) => () => void;
  /** Holds a controller for the item while any claim on it stands; answers the claim's release. */
  readonly claim: (itemId: string, held: ItemHeld) => () => void;
}

/** A store of each claimed item's reply controller, as `ItemInboxes` says, telling `onClaimed` the items claimed as they change. */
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

/** Holds one claimed item's reply controller in the store while it is claimed; draws nothing. */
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
  // Note that a controller with a reply of the item's on its way or queued, an answer among them, holds its own claim until it settles, so a card leaving the screen mid-send keeps its queue and its sending line.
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

/** No item claimed yet. */
const NO_CLAIMS: ReadonlyMap<string, ItemHeld> = new Map();

/**
 * Holds the reply controller of each item a card or a tab draws
 * (`ItemInboxes`) around the feed and the threads opened beside it, so a
 * card and its tab write through the same one.
 */
export function FeedThreadsProvider({
  readerId,
  agents,
  tasks,
  children,
}: {
  readerId: string | undefined;
  agents: AgentsControl;
  /** The window's tasks, whose workspace's people and agents every card's and thread's `@` offers, read through one source (`SharedMentionsProvider`). */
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

/** What a task agent's Inbox thread is drawn from, a card's or its tab's. */
interface TaskThreadProps {
  holder: InboxAnyHolder;
  row: InboxRow;
  /** Whether the item itself is unread, which New stands by, before the newest reply someone else wrote; never a reminder of the reader's come due, which makes no reply new. */
  unread: boolean;
  whole: InboxItem | undefined;
  tasks: TasksControl;
  agents: AgentsControl;
  marks: InboxReadMarks;
  /** Whether every reply stands, as the thread's tab draws it, rather than the earlier ones folded; its log opens on its New rule. */
  allReplies: boolean;
  /** View thread on each message; none where the thread is the one viewed. */
  onView: (() => void) | undefined;
  /** Whether the box is drawn, a card's only while it stands near the screen, a tab's always; a thread drawing none writes nothing. */
  boxed: boolean;
  /** Draws the thread's messages and its box, handed the messages' keys, first to last, as a log counting those landing below its reader reads them. */
  frame: (messages: ReactNode, box: ReactNode, keys: readonly string[]) => ReactNode;
  /** When the item's reminder that came due was for, as its feed entry kept it, which its message's mark says where the item no longer carries it. */
  dueAt?: number | undefined;
  /** Removes the card's reminders that came due, which every message's Remove reminder presses; none where none came due or no card holds the thread. */
  onRemoveDue?: (() => void) | undefined;
}

/**
 * A thread writing through the controller the window's Inbox holds for its
 * item (`ItemInboxes`), which it claims while it draws its box; its messages
 * stand from the feed's own item whether or not a controller stands.
 */
function HeldTaskThread({
  inboxes,
  ...props
}: TaskThreadProps & { inboxes: ItemInboxes }): React.JSX.Element {
  const itemId = props.row.id;
  const { boxed } = props;
  // Note that the claim reads what holds the item as it is made alone, since an item's holder and agent never change, so a fresh read of the list claims nothing again.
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

/** A thread writing through a controller of its own, as a Manager's page's Inbox tab draws its cards, which holds no item's beside them. */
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

/** A task agent's Inbox thread, through its item's controller where the window's Inbox holds one, else its own (`TaskThreadBody`). */
function TaskThread(props: TaskThreadProps): React.JSX.Element {
  const inboxes = useContext(ItemInboxesContext);
  const { holder } = props;

  // Note that every thread offers at an @ what its holder's page does, through the feed's shared source, so no card reads anything of its own for it as it mounts.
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

/**
 * A task agent's Inbox thread as a card or its tab draws it, its messages
 * from the feed's own item and, while a controller stands, the newer of it
 * and the controller's read: its first
 * message, the earlier replies folded where `allReplies` is off, New, its
 * replies, and the Inbox's own box, the item's ask standing as the Inbox's
 * thread stands it: inside the box while it waits on the reader, held still
 * under its message while it waits on someone else, and as answered once it
 * is. `frame` lays the messages and the box out, a card's one under the
 * other and a tab's the box at its foot.
 */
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
  /** The item's reply controller; none while nothing claims it, which draws no box. */
  inbox: TaskInboxControl | undefined;
}): React.JSX.Element {
  const readerId = tasks.me;
  const reader = useReaderAuthor(readerId);
  const now = useMinute();
  const { agents: listed } = useTaskListCollections();
  const agentRow = useTaskListRow(listed, row.agentId);

  const holdingTask = holderTask(holder);

  // Note that the agent is named as the Inbox's thread names it, its card hung from its name, and a Manager's own item, on no task, wears its Manager's face, as its chat does.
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

  // Note that pictures read as the controller reads them, so a thread with none standing still draws them.
  const ownImages = useMemo<InboxImageReads>(
    () => ({ read: (itemId, attachmentId) => readInboxImage({ itemId, attachmentId }) }),
    [readInboxImage],
  );

  const images = inbox?.images ?? ownImages;

  const held = [...(inbox?.board.open ?? []), ...(inbox?.board.settled ?? [])].find(
    (each) => each.id === row.id,
  );

  // Note that the thread draws whichever of the feed's own item and the Inbox's read changed last, so neither a send here nor a read landing there is drawn over.
  const item = newerItem(held, whole);
  const [earlierOpen, setEarlierOpen] = useState(allReplies);
  const scope = useRef<HTMLDivElement>(null);
  const markUnread = () => void marks.onMark(row, true);
  const thread = item?.thread ?? NO_MESSAGES;

  const pending =
    inbox === undefined || item === undefined ? [] : pendingRepliesOn(inbox.pendingReplies, item);

  const undelivered =
    inbox === undefined || item === undefined ? [] : undeliveredRepliesOn(inbox, item);

  // Note that a find open over the feed draws every reply, so it finds in those the card folds too.
  const finding = useFindOpen();

  // Note that a member's resolve without an answer stands as its resolver's message, as an answer does, after the last message written by then, so its note is drawn with it rather than as a message of its own.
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
  // Note that the card keeps the replies it drew while the feed stays open, so a reply landing adds under them rather than folding the oldest away.
  const latest = useShownReplies(row.id, item !== undefined && boxed, replies, false);
  const earlier = earlierOpen || finding ? [] : replies.slice(0, replies.length - latest.length);

  const shown = replies.slice(earlier.length);
  const skipped = earlier.length;

  // The keys of the messages drawn, first to last, each resolve after the message it stands after, as the thread's log counts those landing below its reader.
  const keys = useMemo(() => {
    const [first, ...rest] = drawnThread;
    const drawn = first === undefined ? [] : [first, ...rest.slice(skipped)];

    return drawn.flatMap((each) => [
      each.id,
      ...(resolvedAfter.get(each.id) ?? []).map((resolve) => resolve.id),
    ]);
  }, [drawnThread, skipped, resolvedAfter]);

  // Note that New stands where it stood as the thread was first drawn for the reader, a card's as it first stood near the screen, so neither viewing it nor a reply landing later moves New or where its log stands.
  const line = useNewLine(
    row.id,
    item !== undefined && boxed,
    newLineOf({
      root: root === undefined ? undefined : itemLineMessage(root, readerId),
      replies: replies.map((each) => itemLineMessage(each, readerId)),
      unread,
    }),
  );

  const newAt = newLineAt(
    shown.map((each) => itemLineMessage(each, readerId)),
    line,
  );

  const newId = newAt === undefined ? undefined : shown[newAt]?.id;
  const ask = item === undefined ? undefined : chatAskOf(item, readerId);
  const asking = openAskOf(thread);

  // Note that the ask stands held still under the message carrying it while it waits on someone else; once answered, its card heads the reply that answered it (`AnswerHead`), as the Inbox's thread stands it.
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

  // Note that a reminder come due stays marked while the feed stays open, once viewing the card lets it go, so its line does not drop out from under the reader; one set again on the whole item lets it go.
  const heldMark = useHeldReminder(
    row.id,
    item !== undefined && boxed,
    standing,
    // Note that a reminder come due on the whole item stands in the entry's `dueAt` alone, its item no longer carrying its time.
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
          <EarlierFold count={earlier.length} onOpen={() => setEarlierOpen(true)} />
          {shown.map((each) => (
            <div key={each.id} className="contents">
              {each.id === newId ? <NewRule lands={allReplies} /> : null}
              {message(each)}
            </div>
          ))}
          {/* Note that the reader's replies the item does not hold yet stand as its thread's last messages, where each lands, the ones that did not go first, as the Inbox's thread stands them, each under its key, which no other reply shares. */}
          {undelivered.map((reply) => lineOf(reply.key, { kind: ITEM_LINE.UNDELIVERED, reply }))}
          {pending.map((reply) => lineOf(reply.key, { kind: ITEM_LINE.SENDING, reply }))}
        </div>,
        // Note that the box is a live composer, drawn only while the card stands near the screen, since a long feed cannot hold one for every card.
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
            // Note that a Manager's ask on a message of its chat is answered in that message's thread, so its box is the thread's, as the thread's own card draws it.
            threadReply={managerAskMessage(item, agentRow?.kind) !== undefined}
          />
        ),
        keys,
      )}
    </InboxPictures>
  );
}

/** A task agent's Inbox thread as its card: its place at its head, its latest replies, and its box (`TaskThread`). */
function TaskThreadCard({
  entry,
  whole,
  doors,
  near,
}: {
  entry: FeedTaskThread<InboxAnyHolder, InboxRow>;
  whole: InboxItem | undefined;
  doors: CardDoors;
  /** Whether the card stands near the screen, which alone draws its box. */
  near: boolean;
}): React.JSX.Element {
  const { tasks, agents, acts, onViewThread } = doors;
  // Note that the minute is the feed's own (`useMinute`), the one its entries were weighed at.
  const now = useMinute();
  const { holder } = entry;
  const current = useCurrentCard(entry.key);
  // Note that removing the reminder come due lets go of the one the feed holds for the thread too, so its mark goes.
  const removeDue = lettingGo(useReminderLetGo(entry.item.id), removeDueOf(entry, acts, now));
  const task = holderTask(holder);
  const place = useItemPlace(holder, tasks);
  const inboxes = useContext(ItemInboxesContext);

  // Note that the item's draft is its controller's, where the window's Inbox holds one; a card with no controller standing keeps an already read notice open, since its draft cannot be weighed.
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

  // Note that the thread opens beside the feed where the feed's holder takes it, New standing where it stood unread as it opened; else where the card's place opens.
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

/**
 * A task agent's Inbox thread as its tab beside the window's Inbox feed
 * draws it (`STRIP_TAB_KIND.INBOX_THREAD`), as a Manager's thread tab draws
 * its own: the whole thread in the log the tab scrolls, New where it stood
 * as the thread was opened, and the Inbox's box at its foot, the ask
 * waiting on the reader inside it, as the card holds it. It says the thread
 * is gone once the Inbox no longer holds its item.
 */
export function InboxThreadTab({
  itemId,
  groups,
  whole,
  unread,
  tasks,
  agents,
  marks,
}: {
  /** The thread's Inbox item, by its id. */
  itemId: string;
  /** The reader's Inbox items by what holds each, the thread's among them. */
  groups: readonly InboxGroup<InboxAnyHolder>[];
  whole: ReadonlyMap<string, InboxItem>;
  /** Whether the thread was unread as it was opened, which New stands by. */
  unread: boolean;
  tasks: TasksControl;
  agents: AgentsControl;
  marks: InboxReadMarks;
}): React.JSX.Element {
  const found = groups
    .flatMap(({ holder, items }) => items.map((row) => ({ holder, row })))
    .find(({ row }) => row.id === itemId);

  // Note that New is held where it stood as the tab opened, a card's View thread or its tab chosen again, since opening it reads it.
  const [shownUnread] = useState(() => unread || found?.row.unread === true);

  // Note that the thread is read each time its tab is opened while the Inbox is on screen, as the list's pane reads its item, so a Mark unread here stands until the next opening.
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

/** One message of a Manager's thread in its card (`FeedMessage`), its ask under it and its reactions as the chat stands them, offering what the chat's messages offer (`useChatMessageActions`), its Reply in thread opening the thread; a member's words as the chat draws a member's, line breaks kept. */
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
  /** The Manager as the task list lists it; none before it is listed. */
  manager: ListedAgent | undefined;
  models: AgentsControl["models"];
  readerId: string | undefined;
  react: ChatReact;
  onOpenManager: () => void;
  onView: () => void;
  onMarkUnread: () => void;
  remind: MessageRemind | undefined;
  /** Whether the reader's reminder on the thread stands on this message and came due. */
  reminded: boolean;
  /** When that reminder was for. */
  remindedAt?: number | undefined;
  /** Removes that reminder, which its mark's × presses. */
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

/**
 * The lines of a Manager thread's card, first to last: its root and the
 * latest replies the threads read carries, with each member's answer on
 * the Inbox thread of one of its asks laid in where it was written, so
 * what the reader sent stands where they sent it whatever message the ask
 * stands on. A plain reply on an ask's item stands as the chat row the
 * service writes beside it, and as its Inbox copy only until that row lands,
 * so a reply written elsewhere never leaves the card meanwhile. Note that an answer
 * written before the first reply drawn belongs among the folded replies,
 * unless the ask it answers stands on a message the card draws.
 */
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

    // Note that a resolve stands as an answer does, among the folded replies where it came before the first reply drawn, unless its ask stands on a message the card draws.
    if (line.kind === CHAT_THREAD_LINE.RESOLVED) {
      const asked = chatAskMessage(line.item);

      return (
        !folding ||
        firstShown === undefined ||
        line.resolve.at >= firstShown ||
        (asked !== undefined && drawnIds.has(asked))
      );
    }

    // Note that a plain reply stands as its chat row, whose twin a folded row no longer names, so it is laid in only while written after every message drawn, its row not landed yet, which names it (`inboxMessageId`) and stands in its place.
    if (line.message.answers === undefined) return line.message.createdAt >= newest;

    if (!folding || firstShown === undefined) return true;
    const asked = chatAskMessage(line.item);

    return line.message.createdAt >= firstShown || (asked !== undefined && drawnIds.has(asked));
  });
}

/** A Manager as the task list lists it, and its asks; both none before it is listed. */
interface ManagerAsksRead {
  readonly manager: ListedAgent | undefined;
  readonly asks: ManagerAsks | undefined;
}

/**
 * A Manager's asks as its chat draws them, under the messages they were
 * asked from, read off the account's feed as its page reads them, so an
 * answer here moves them there too; none before the Manager is listed.
 */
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

/**
 * A Manager's chat thread as its tab beside the window's Inbox feed draws
 * it, as the Manager's own page draws it beside its chat
 * (`ManagerThreadTab`): the thread whole, its asks among it, and its box.
 */
export function FeedManagerThreadTab({
  tab,
  tasks,
  agents,
  opened,
}: {
  tab: ThreadStripTab;
  tasks: TasksControl;
  agents: AgentsControl;
  /** The thread's mark as its card was pressed open, which its New stands by (`ManagerThreadTab`'s `opened`). */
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

/**
 * A Manager's chat thread as its card: its root, its earlier replies folded
 * under a press that opens the thread in its chat, New, its latest replies,
 * and the thread's own box, its asks drawn and answered through the
 * Manager's own Inbox items, as the chat's thread draws them.
 */
function ManagerThreadCard({
  entry,
  doors,
  near,
}: {
  entry: FeedManagerThread<InboxAnyHolder, InboxRow>;
  doors: CardDoors;
  /** Whether the card stands near the screen, which alone draws its box. */
  near: boolean;
}): React.JSX.Element {
  const { tasks, agents, acts, onViewThread } = doors;
  const readerId = tasks.me;
  const now = useMinute();
  const current = useCurrentCard(entry.key);
  // Note that the chat is read only while the card stands near the screen, the follow its box holds then anyway.
  const chat = useQuery(managerChatQuery(near ? entry.thread.agentId : undefined)).data;

  // Note that the reader's replies the chat already holds stand in the card from the draw their line on its way goes in, ahead of the threads read (`withChatReplies`).
  const read = useMemo(
    () => withChatReplies(entry.thread, chat?.messages, readerId),
    [entry.thread, chat?.messages, readerId],
  );

  // Note that the card keeps the replies it drew while the feed stays open, those the read lets go as a reply lands among them, so a reply landing adds under them rather than folding the oldest away.
  // Note that only the latest replies are held, those its asks are keyed by standing apart as the read carries them.
  const kept = useShownReplies(entry.key, near, read.replies, true);
  // Note that a held reply the latest let go into the replies its asks are keyed by is drawn from that newest copy, so an edit to it is drawn.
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

  // Note that the asks' drafts are the Manager's own items' controller's, as its chat's box holds them.
  const drafted: ItemDrafted =
    asks === undefined ? undefined : (item) => holdsDraft(asks.inbox.draftOf(item));

  // Note that the thread opens beside the feed where the feed's holder takes it; else the Manager's page opens first, since a reveal lands on a chat already drawn, as a row of its ask opens it (`useOpenManagerAsk`).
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

  // Note that New stands where it stood as the card first stood near the screen, while the feed stays open, so viewing the thread, which reads it, leaves it, and a reply landing later stands under it.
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

  const newAt = newLineAt(replied, newLine);
  const earlier = Math.max(0, thread.replyCount - thread.replies.length);

  // Note that the box reads the older replies the thread's asks are keyed by too, so an ask folded in from one is still answered here.
  const messages = [thread.root, ...thread.askedEarlier, ...thread.replies].map(
    (message) => message.id,
  );

  const standing = threadMessageReminder(thread, now);

  // Note that a reminder come due stays marked while the feed stays open, once viewing the card lets it go, so its line does not drop out from under the reader; a reminder the thread's reading settled still stands in its row, so only one set again for later lets the held one go.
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
      {/* Note that the messages' kept pictures are read through the Manager's own, as its chat reads them. */}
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

            // Note that the earlier replies fold before the first reply drawn, after the root and any answer to its ask.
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
      {/* Note that the box is drawn only while the card stands near the screen, as a task thread's is. */}
      {manager === undefined || !near ? null : (
        // Note that the box marks its composer alone as the card's box part, the reader's replies on their way standing over it as messages do.
        <ManagerThreadBox
          agent={manager}
          control={agents}
          shown={false}
          root={thread.rootId}
          messages={messages}
          replyScope={scope}
          landed={landed}
        />
      )}
    </ManagerAsksProvider>
  );

  const place =
    thread.managerTitle ?? (manager === undefined ? "" : agentName(manager, agents.models));

  // Note that the words and the box stand where the Manager's own chat stands them (`AgentPlaceMentions`), so a link reads under its workspace and a pull request's chip says where it stands.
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

/** An agent the reader started that failed, as a card of its own: the agent, when, and that it failed; no Remind me. */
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

  const open = () => {
    readEntry(entry, acts);

    if (agent.taskId === null) tasks.agentView.onOpen(agent.id);
    else tasks.onShowAgent(agent.taskId, agent.id);
  };

  // Note that the failure is no message of a thread, so it offers its agent's link and Mark as unread alone.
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

/** The entry an item stands in: its own thread's card, or the Manager thread it is folded into; none where the feed holds it nowhere. */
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

/** A card's box, marked as a part of its card the feed may hold the reader's place on (`useNewAbove`), so a reply laid in above it moves it nothing while the reader reads at it; none where no box stands. */
function ReplyBoxPart({ children }: { children: ReactNode }): ReactNode {
  return children === null || children === undefined ? null : (
    <div data-place-part="box">{children}</div>
  );
}

/** One entry's card, as its kind draws it. */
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

/**
 * One card in its place in the feed, which follows whether it stands near the
 * screen: its box is drawn only while it does, and the last card drawn asks
 * for the next page as it comes near (`onNear`). Note that it is drawn again
 * only as what it is handed changes, so a page laid in under it draws none
 * of the cards above.
 */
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

  // Note that the card is read as the reader views it, watched from the feed's one observer.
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

/** The feed's cards, one under another, a block's gap apart as every list of cards stands its cards (`SuggestionCards`, a Manager's overview). */
function FeedCards({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="inbox-feed-cards flex min-w-0 flex-col gap-block-gap">{children}</div>;
}

/** The feed while it is read, drawn as its cards are: each card's frame, its place, and its messages' lines (`FEED_SKELETON_CARDS`). */
export function InboxFeedSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={FEED_WORDS.READING}>
      <FeedCards>
        {FEED_SKELETON_CARDS.map((card, at) => (
          // Note that the cards are a fixed declaration, so each keeps its place in it.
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

/** Needs you, empty: the reader is caught up, with a way on to what is still unread, or to everything where nothing is. */
function CaughtUp({
  unread,
  onShow,
}: {
  unread: number;
  onShow: (list: FeedList) => void;
}): React.JSX.Element {
  return (
    <EmptyState
      icon={<CheckCheckIcon />}
      title={FEED_WORDS.CAUGHT_UP}
      replayUnmasked
      action={
        unread === 0
          ? { label: FEED_WORDS.SHOW_ALL, onClick: () => onShow(FEED_LIST.ALL) }
          : { label: showUnreadWords(unread), onClick: () => onShow(FEED_LIST.UNREAD) }
      }
    >
      <ReplayUnmask>{FEED_WORDS.CAUGHT_UP_LINE}</ReplayUnmask>
    </EmptyState>
  );
}

/** What the Inbox shortcuts sheet names each of the feed's keys. */
const TRIAGE_WORDS = {
  GROUP: "Inbox",
  NEXT: "Next card",
  PREVIOUS: "Previous card",
  RESOLVE: "Resolve and go to next",
  TOGGLE_READ: APP_SHORTCUTS[APP_COMMAND.TOGGLE_READ].label,
  REPLY: "Reply in the card",
  SHOW: "Show shortcuts",
} as const;

/** The keys the feed answers, as its `?` sheet lists them, each the window's own chord for its command. */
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

/** How far under the feed's top edge the card the keyboard stands on is brought, so its head reads first. */
const STOOD_ON_INSET = 12;

/** The card the keyboard stands on, which each card reads for its ring alone, so a step draws only the two cards it moves between. */
interface CurrentCard {
  readonly key: () => string | undefined;
  readonly subscribe: (heard: () => void) => () => void;
  /** Whether the feed's keys answer now: the feed drawn, and the keyboard its own (`feedHoldsKeys`). */
  readonly holds: () => boolean;
}

const NO_CURRENT_CARD: CurrentCard = {
  key: () => undefined,
  subscribe: () => () => undefined,
  holds: () => false,
};

const CurrentCardContext = createContext<CurrentCard>(NO_CURRENT_CARD);

/** Whether the column beside the feed holds the page's keys, so no card takes the number keys (`InboxFeedProps.keysAside`). */
const KeysAsideContext = createContext(false);

/** Whether the keyboard stands on the card of `key`. */
function useCurrentCard(key: string): boolean {
  const current = useContext(CurrentCardContext);

  return useSyncExternalStore(current.subscribe, () => current.key() === key);
}

/**
 * The number keys given to the open ask of the card the keyboard stands on,
 * while the feed holds the keys and its page's column beside it does not,
 * and to no other card's, whose options are drawn unnumbered.
 */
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

/** A card the keyboard stands on in the feed drawn in `frame`, kept where each card can hear it move. */
function useCurrentCardStore(
  currentKey: string | undefined,
  frame: React.RefObject<HTMLDivElement | null>,
): CurrentCard {
  const held = useRef(currentKey);
  const heard = useRef(new Set<() => void>());

  // Note that a feed hidden under a thread filling the window (`hidden` on its page) answers nothing.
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

/** Whether the keyboard is the feed's: nothing holds the focus, or what does stands in the feed, so a focused sidebar row's U answers over the feed's. */
function feedHoldsKeys(frame: HTMLElement | null): boolean {
  const focused = document.activeElement;

  return focused === null || focused === document.body || (frame?.contains(focused) ?? false);
}

/** Whether words are selected on the page, whose R quotes them rather than going into the card's box. */
function wordsSelected(): boolean {
  const selection = window.getSelection();

  return selection !== null && !selection.isCollapsed;
}

/** A feed card's element by its entry's key, as its slot marks it. */
function cardElement(lines: HTMLElement | null, key: string): HTMLElement | undefined {
  return [...(lines?.querySelectorAll<HTMLElement>("[data-place-key]") ?? [])].find(
    (each) => each.dataset.placeKey === key,
  );
}

/** Marks an entry unread again, as its card's own Mark as unread does: an item by its mark, a Manager's thread from its latest message; an agent that failed keeps no such mark. */
function unreadEntry(
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>,
  acts: FeedActs,
): void {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      void acts.marks.onMark(entry.item, true, { quiet: true });

      return;
    case FEED_ENTRY.MANAGER_THREAD: {
      // Note that a thread is marked unread from a message, as its card's own Mark as unread is, here its latest, since a mark from none leaves it as it stands.
      const latest = entry.thread.replies.at(-1) ?? entry.thread.root;
      acts.markAgent({
        agentId: entry.thread.agentId,
        readMark: READ_MARK.UNREAD,
        thread: entry.thread.rootId,
        unreadFrom: { messageId: latest.id, sentAt: latest.createdAt },
      });

      return;
    }

    // Note that an agent's failure keeps no mark that unread could set, so U leaves a read one as it stands.
    case FEED_ENTRY.AGENT_FAILED:
      return;
    default:
      absurd(entry);
  }
}

/** The Inbox items of an entry that E resolves: its item, or the asks folded into its thread; none for an agent that failed. */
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

/** What the feed's keys hand the feed: the card they stand on, and whether their sheet stands. */
interface FeedTriage {
  readonly current: CurrentCard;
  readonly sheet: boolean;
  readonly onHideSheet: () => void;
}

/**
 * The feed's keyboard triage, through the Inbox's own chords: J and K stand
 * on the next and previous card, ringed and brought to the feed's top; E
 * resolves it (an open ask closed unanswered, with Undo on its toast), reads
 * it, and stands on the next; U marks it read or unread; R puts the caret in
 * its box; and ? opens the sheet of these keys. Note that E, U, and J and K
 * answer only while the keyboard is the feed's (`feedHoldsKeys`), and R
 * gives way to Reply to selection while words are selected.
 */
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
  /** The feed's view reads, which a card U marks unread is held viewed in. */
  viewReads: FeedViewReads;
  /** Hands the page's keys to the feed's column (`InboxFeedProps.onFeedKeys`). */
  onFeedKeys: (() => void) | undefined;
}): FeedTriage {
  const [currentKey, setCurrentKey] = useState<string | undefined>(undefined);
  const [sheet, setSheet] = useState(false);
  const current = useCurrentCardStore(currentKey, frame);
  const resolve = useInboxResolver();
  const at = currentKey === undefined ? -1 : cards.findIndex((entry) => entry.key === currentKey);
  const stoodOn = cards[at];

  // Note that the card is brought to the top of the feed's own scroller (`topWithin`) once it is drawn ringed, never through `scrollIntoView`, which would scroll every box around it.
  // Note that standing on a card hands the feed's column the page's keys, so the number keys pick from the card the keyboard now stands on, never a thread left beside it.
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

  // Note that a close reads what it closes, so E reads the rest of the card, its thread and the asks it closes none of, as reading it does, and never acknowledges a notice it closes, whose second Undo could not take back the close.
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

  // Note that a card U marks unread is held as viewed for the rest of its stay on screen, so the second it has not yet stood there never reads it back.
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

  // Note that a feed hidden under a thread filling the window (`hidden` on its page) answers nothing, and a key answers only while the keyboard is the feed's, since an offer that claims nothing still runs where no other stands.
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

/** How many times the feed has been opened since it was drawn, which a new opening's fresh order is keyed by. */
function useOpenings(shown: boolean): number {
  const [openings, setOpenings] = useState(0);
  const [was, setWas] = useState(shown);

  if (shown !== was) {
    setWas(shown);

    if (shown) setOpenings((count) => count + 1);
  }

  return openings;
}

/** What the feed is drawn from. */
export interface InboxFeedProps {
  tasks: TasksControl;
  /** The agents' doors every card's box writes through. */
  agents: AgentsControl;
  /** The reader's Inbox items by what holds each, before any reminder is weighed. */
  groups: readonly InboxGroup<InboxAnyHolder>[];
  /** Each item whole, its thread with it, by its id. */
  whole: ReadonlyMap<string, InboxItem>;
  marks: InboxReadMarks;
  /** Whether the Inbox's own reads are still out, which the feed waits on as its threads' read. */
  reading: boolean;
  /** Whether the Inbox's own reads did not answer, which the feed says over the cards it holds, with Retry (`onRetry`); none says nothing. */
  failed?: boolean | undefined;
  onRetry?: (() => void) | undefined;
  /** Whether the feed is on screen; each time it comes back, its order is the newest first again. */
  shown: boolean;
  /** The Manager the feed is narrowed to, as its page's Inbox tab draws it; none narrows nothing. */
  managerId?: string | undefined;
  /** The item a link asked the Inbox for, whose card the feed brings into view once it has landed; none asks for none. */
  focus?: string | undefined;
  /** The workspace the Inbox lists, whose Managers' threads and agents' failures alone the feed lists, as it lists that workspace's tasks' items alone; none keeps to none. */
  workspaceId?: string | undefined;
  /** Draws the head the switch and Mark all as read stand in, at its end; none draws them in a row of their own over the cards. */
  head?: ((actions: ReactNode) => ReactNode) | undefined;
  /** Whether the head is a phone's, whose corners fit glyphs alone: the switch stands in a row of its own over the cards. */
  phone?: boolean | undefined;
  /** Opens a thread beside the feed, in the window's side panel; none opens it where its card's place opens. */
  onViewThread?: ((viewed: ViewedThread) => void) | undefined;
  /** Whether the column beside the feed holds the page's keys (`useColumnFocus`), whose threads then take the number keys rather than the card the keyboard stands on. */
  keysAside?: boolean | undefined;
  /** Hands the page's keys to the feed's column as its keys step onto a card; none where the feed stands in no page's columns. */
  onFeedKeys?: (() => void) | undefined;
}

/** The feed, a fresh order each time it is opened (`useOpenings`); see the module's head. */
export function InboxFeed(props: InboxFeedProps): React.JSX.Element {
  const openings = useOpenings(props.shown);

  return <OpenedFeed key={openings} {...props} />;
}

/** The feed as one opening of it draws it, its order held from the delivery it opened on. */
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
}: InboxFeedProps): React.JSX.Element {
  const now = useMinute();
  const readerId = tasks.me;
  const { threads, pending: threadsPending } = useFeedThreads(readerId, workspaceId);
  const allFailed = useFailedAgents();
  const acts = useFeedActs(marks);

  // Note that the failures are the account's, every workspace's, so they are kept to the one the Inbox lists, as its items are.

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

  // The order held since the feed opened, and the cards the list showed, each kept for the next delivery.
  // Note that the order is held only once every read the feed draws from has landed, so a read landing late is laid in by its activity rather than standing first as new.
  const landed = !reading && !threadsPending;
  const held = useRef<FeedOrder | undefined>(undefined);

  const ordered = useMemo(
    () => feedOrder(landed ? held.current : undefined, entries),
    [landed, entries],
  );

  const [list, chooseList] = useKept(KEPT_LIST, FEED_LIST.NEEDS_YOU);

  // Note that the cards a list keeps in place are kept with that list, so a list chosen anywhere else, as in a Manager's Inbox, keeps none of another's.
  const heldListed = useRef<{ readonly list: FeedList; readonly keys: readonly string[] }>({
    list,
    keys: [],
  });

  // Note that the card a link asked for is the reader's to see though the list would leave it out.
  const focusKey = focus === undefined ? undefined : entryHolding(ordered.entries, focus)?.key;

  const listed = useMemo(() => {
    const kept = heldListed.current.list === list ? heldListed.current.keys : [];

    return feedListed(ordered.entries, list, focusKey === undefined ? kept : [...kept, focusKey]);
  }, [list, ordered, focusKey]);

  useLayoutEffect(() => {
    held.current = landed ? ordered.order : undefined;
    heldListed.current = { list, keys: listed.held };
  });

  const cards = listed.entries;
  const unread = feedUnreadCount(ordered.entries);
  const needing = feedNeedsYouCount(ordered.entries);
  // The cards drawn: the first pages, and as far down as the card a link asked for, however far it stands.
  const [paged, setPaged] = useState(FEED_PAGE);
  const focusAt = focusKey === undefined ? -1 : cards.findIndex((entry) => entry.key === focusKey);

  // Note that the cards down to the one a link asked for count as drawn pages, so the next page follows it and they stay drawn once the link lets go.
  if (focusAt >= paged) setPaged(focusAt + 1);
  const drawn = cards.slice(0, Math.max(paged, focusAt + 1));
  const nextPage = useCallback(() => setPaged((count) => count + FEED_PAGE), []);

  const showList = (next: FeedList) => {
    heldListed.current = { list: next, keys: [] };
    chooseList(next);
  };

  // Note that Mark all as read marks every item of the feed, which the service takes to settle the reader's chat threads too, and draws each thread and agent read at once.
  const markAll = () => {
    const rows = ordered.entries.flatMap((entry) =>
      entry.kind === FEED_ENTRY.TASK_THREAD
        ? [entry.item]
        : entry.kind === FEED_ENTRY.MANAGER_THREAD
          ? entry.asks.map(({ item }) => item)
          : [],
    );

    (managerId === undefined ? marks.onMarkAll : marks.onMarkEach)(rows);

    for (const entry of ordered.entries) {
      if (entry.kind !== FEED_ENTRY.TASK_THREAD && entry.unread) readEntry(entry, acts);

      if (entry.kind === FEED_ENTRY.TASK_THREAD && entry.due) {
        void marks.onRemind(entry.item, null, { quiet: true });
      }
    }
  };

  // Note that a phone's head fits glyphs alone, so its switch stands in a row of its own over the cards.
  const listSwitch = (
    <ReplayUnmask>
      <ChoiceBar
        label={FEED_WORDS.LIST}
        items={[
          {
            value: FEED_LIST.NEEDS_YOU,
            label: FEED_WORDS.NEEDS_YOU,
            count: needing === 0 ? undefined : String(needing),
          },
          {
            value: FEED_LIST.UNREAD,
            label: FEED_WORDS.UNREAD,
            count: unread === 0 ? undefined : String(unread),
          },
          { value: FEED_LIST.ALL, label: FEED_WORDS.ALL },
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

  // Note that a card is read once the reader has viewed it (`useFeedViewReads`), what of it is unread and its reminder come due, never its open ask or a reminder still ahead.
  const byKey = useMemo(
    () => new Map(ordered.entries.map((entry) => [entry.key, entry] as const)),
    [ordered.entries],
  );

  // Note that each card's New stands where it stood as the card first stood near the screen while this opening of the feed stands, so a card read by viewing keeps it (`useNewLine`).
  const [newLines] = useState(newLineHolds);
  // Note that each card keeps the reminder come due it marked while this opening stands, once viewing it lets that go (`useHeldReminder`).
  const [reminders] = useState(heldReminders);
  // Note that each card keeps the replies it drew as it first stood near the screen while this opening stands, so a reply landing adds under them and folds none away (`useShownReplies`).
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

  const feedFrame = useRef<HTMLDivElement>(null);
  const focused = useRef<string | undefined>(undefined);
  const centering = useRef(false);
  const drawnKeys = useMemo(() => drawn.map((entry) => entry.key), [drawn]);

  // Note that a card landing above the reader leaves the card they read where it stood, and says so in the pill over the feed, a list chosen counting none.
  const newAbove = useNewAbove({
    scroller: stream,
    keys: drawnKeys,
    narrowing: list,
    holding: centering,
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

  // Note that the card a link asked for is brought to the middle of the feed's own scroller as it lands, so the reader meets the item the link named, and held there as the cards take their size, each card's body drawn once its item's controller stands, until the reader scrolls themselves.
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

    // Note that the reader is heard over the whole frame, so a press on the pill over the cards lets go too, before it goes up to them.
    for (const kind of READER_SCROLLS) ear.addEventListener(kind, letGo, { passive: true });

    return letGo;
  }, [landed, focusKey]);

  const waiting = !landed && cards.length === 0;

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
        <NewItemsPill toward={NEW_ITEMS_TOWARD.UP} {...newAbove} />
        <KeysSheet
          open={triage.sheet}
          groups={TRIAGE_KEYS}
          closer={APP_SHORTCUTS[APP_COMMAND.INBOX_SHORTCUTS].chord}
          onDismiss={triage.onHideSheet}
        />
        <div ref={stream} className="inbox-feed-stream min-h-0 flex-1 overflow-y-auto">
          {/* Note that under the window's head the cards open a section's gap below its hairline, as a collection page's content opens under its toolbar (`CollectionPage`). */}
          <div
            className={`mx-auto flex min-h-full w-full max-w-page-measure flex-col px-list-inset pb-list-inset ${head === undefined ? "" : "pt-section-gap"}`}
          >
            {/* Note that the Inbox's read failing is said over the cards the threads read still holds, which stand. */}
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
              readFailed ? null : list === FEED_LIST.NEEDS_YOU ? (
                <CaughtUp unread={unread} onShow={showList} />
              ) : (
                <EmptyState
                  icon={<EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />}
                  action={
                    list === FEED_LIST.UNREAD
                      ? { label: FEED_WORDS.SHOW_ALL, onClick: () => showList(FEED_LIST.ALL) }
                      : undefined
                  }
                >
                  {list === FEED_LIST.UNREAD ? FEED_WORDS.NOTHING_UNREAD : FEED_WORDS.NOTHING}
                </EmptyState>
              )
            ) : (
              <FeedViewReadsProvider value={viewReads}>
                <NewLinesContext.Provider value={newLines}>
                  <HeldRemindersContext.Provider value={reminders}>
                    <ShownRepliesContext.Provider value={shownReplies}>
                      <CurrentCardContext.Provider value={triage.current}>
                        <KeysAsideContext.Provider value={keysAside}>
                          <FeedCards>
                            {drawn.map((entry, at) => (
                              <FeedSlot
                                key={entry.key}
                                entry={entry}
                                whole={whole}
                                doors={doors}
                                onNear={
                                  at === drawn.length - 1 && drawn.length < cards.length
                                    ? nextPage
                                    : undefined
                                }
                              />
                            ))}
                          </FeedCards>
                        </KeysAsideContext.Provider>
                      </CurrentCardContext.Provider>
                    </ShownRepliesContext.Provider>
                  </HeldRemindersContext.Provider>
                </NewLinesContext.Provider>
              </FeedViewReadsProvider>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * A Manager's page's Inbox tab as the feed narrowed to that Manager: its
 * chat's threads the reader is in, and its own Inbox items, read as its page
 * reads them (`inbox`), with the switch and Mark all as read in a row of their
 * own over the cards.
 */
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
  /** The Manager's item the page asked for, whose card the feed brings into view; none asks for none. */
  focus?: string | undefined;
  /** Whether the column beside the feed holds the page's keys (`InboxFeedProps.keysAside`). */
  keysAside: boolean;
  /** Hands the page's keys to the feed's column (`InboxFeedProps.onFeedKeys`). */
  onFeedKeys: () => void;
  /** The Manager's items as its page reads them. */
  inbox: Pick<HeldTaskInboxControl, "board" | "reading">;
  /** The Manager as the holder of its items. */
  holder: InboxAnyHolder;
  managerId: string;
  /** The Manager's workspace, whose read marks the feed moves. */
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
