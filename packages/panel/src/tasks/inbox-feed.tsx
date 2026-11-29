/**
 * inbox-feed.tsx -- the Inbox as one feed of cards, as Slack's Threads lists a member's threads: every thread the reader is in, one card each, newest activity first, each read, answered, and replied to in place.
 *
 * Behind `EXPERIMENT.INBOX_FEED`, the window's Inbox (`desktop-inbox.tsx`)
 * and a Manager's page's Inbox tab draw this in place of their list. What
 * it lists, in what order, and what reads unread are the shared model's
 * (`@repo/features/inbox-feed-model`), which the iPhone's feed reads too:
 *
 * - A task agent's Inbox thread: a card holding its first message (six lines
 *   at most, `LineClamp`), "N earlier replies" folding the rest, a New rule
 *   before the newest reply someone else wrote while it is unread, its latest
 *   three replies, and under them the Inbox's own box (`InboxAnswerBox`) over
 *   the item's agent, an open ask waiting on the reader standing inside it.
 * - A Manager's chat thread: its root, its latest replies as the threads read
 *   carries them, New before the first reply someone else wrote past the
 *   reader's mark of it, and the thread's own box (`ManagerThreadBox`), an
 *   ask of the thread waiting on the reader standing in it as the chat's
 *   thread holds one. Its earlier replies fold under a press that opens the
 *   thread in its chat, since the read carries only the latest.
 * - An agent the reader started that failed, a card of its own read by the
 *   reader's agent read mark, with no Remind me.
 *
 * Each card's head names its place, the task or the Manager, which opens it
 * (`FeedCard`), with Remind me and Mark as read at its end. Each message
 * offers Mark unread from here, a Manager's moving the thread's mark back to
 * it (`agents.markRead` with `thread`), a task thread's marking its whole
 * item unread, and View thread, which opens where the Inbox's row opens: the
 * task, or the Manager's chat thread. Opening a place, a card's check, and
 * Mark all as read read it; a reply or an answer leaves it read, as the
 * service keeps the reader's own words read for them. A due reminder is let
 * go as its card is read, since an item keeps no mark it could be read past.
 *
 * The order holds while the feed stands: a card read or written on in place
 * keeps its place until the Inbox is opened again, and a card new to the
 * feed, or whose reminder came due, stands first (`feedOrder`). Unreads
 * narrows it to what is unread, keeping a card read while it stands
 * (`feedUnreads`). Only the newest page of Manager threads is held
 * (`MANAGER_THREADS_PAGE`); older ones are not paged.
 *
 * A reader in hundreds of threads would freeze the window were every card
 * drawn at once, each with a live box, so the feed draws its cards a page at
 * a time (`FEED_PAGE`), the next as the last drawn comes within a screenful
 * of the screen, and a card's box only while the card stands near the screen
 * (`@repo/ui`'s `useNearView`). Unreads' count and Mark all as read still
 * read every card the feed holds, drawn or not, and a card a link asks for
 * is drawn however far down it stands.
 */

import type { ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { type InboxRow, inboxRowOf } from "@repo/features/inbox-digest";
import {
  FEED_ENTRY,
  type FeedAgentFailed,
  type FeedEntry,
  type FeedManagerThread,
  type FeedOrder,
  type FeedTaskThread,
  feedOrder,
  feedUnreadCount,
  feedUnreads,
  inboxFeedEntries,
} from "@repo/features/inbox-feed-model";
import {
  holderName,
  holderTask,
  INBOX_NOT_READ,
  type InboxAnyHolder,
  type InboxGroup,
  MARK_ALL_READ,
} from "@repo/features/inbox-list-model";
import { REMIND_TIMES, remindWords } from "@repo/features/inbox-remind-times";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  type InboxItem,
  type InboxMessage,
  openAskOf,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { CHAT_ASK, chatAskOf, chatAsksByMessage } from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  MANAGER_THREAD_REPLIES_SHOWN,
  type ManagerThreadMessage,
  type ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { READ_MARK } from "@repo/features/read-mark";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  ChannelMessage,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FeedCard,
  FeedCardSkeleton,
  GlyphSlot,
  IconButton,
  LineClamp,
  type MenuAction,
  QuietWords,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
  ThreadReplies,
  ThreadRule,
  TIME_LOOK,
  Time,
  Tooltip,
  useMenu,
  useMinute,
  useNearView,
} from "@repo/ui";
import {
  AlarmClockIcon,
  CheckCheckIcon,
  CheckIcon,
  ICON_SIZE,
  MailIcon,
  MessageSquareTextIcon,
} from "@repo/ui/icons";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { absurd } from "effect";
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorRef } from "../actor-ref.js";
import { MessageAction } from "../ai-elements/message.js";
import { ActionMenu } from "../desktop/action-menu.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { managerThreadsQuery } from "../live-reads.js";
import { usePerson } from "../member-directory.js";
import { centerWithin } from "../scroll-within.js";
import {
  useFailedAgents,
  useManagerWorkspaces,
  useNamedTask,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { agentName } from "./agent-model.js";
import { AgentPicturesProvider, useAgentPictureDoor } from "./agent-pictures.js";
import { InboxAnswerBox } from "./inbox-answer-box.js";
import {
  AnsweredCard,
  AskControls,
  DraftQuestion,
  HeldControls,
  sendFromPane,
} from "./inbox-ask-controls.js";
import { MessageWords } from "./inbox-message.js";
import { InboxPictures } from "./inbox-pictures.js";
import { REMIND_ME } from "./inbox-remind.js";
import {
  AskSends,
  ChatMessageAsk,
  type ManagerAsks,
  ManagerAsksProvider,
} from "./manager-chat-ask.js";
import { ChatMessageFiles, ManagerThreadBox } from "./manager-chat-tab.js";
import { TranscriptWords } from "./transcript-blocks.js";
import type { AgentsControl } from "./use-agents.js";
import { type InboxReadMarks, useInboxReadMarks } from "./use-inbox-read-marks.js";
import { type HeldTaskInboxControl, useTaskInbox } from "./use-task-inbox.js";
import type { TasksControl } from "./use-tasks-tab.js";

/** What the feed says, wherever it says it. */
export const FEED_WORDS = {
  UNREADS: "Unreads",
  MARK_READ: "Mark as read",
  MARK_UNREAD_FROM: "Mark unread from here",
  VIEW_THREAD: "View thread",
  AGENT_FAILED: "Agent failed",
  NOTHING: "Nothing here.",
  NOTHING_UNREAD: "Nothing unread.",
  NEW: "New",
  REMINDER: "Reminder",
  READING: "Reading your inbox…",
} as const;

/** Unreads, named with how many cards are unread, as a glyph alone names it. */
function unreadsLabel(count: number): string {
  return count === 0 ? FEED_WORDS.UNREADS : `${FEED_WORDS.UNREADS}, ${count}`;
}

/** The fold over a thread's earlier replies. */
function earlierWords(count: number): string {
  return count === 1 ? "1 earlier reply" : `${count} earlier replies`;
}

/** How many of a thread's latest replies its card shows, as many as the threads read carries of a Manager's. */
const LATEST_REPLIES = MANAGER_THREAD_REPLIES_SHOWN;

/** How many cards the feed draws at first, and how many more each time the last drawn comes near the screen. */
const FEED_PAGE = 20;

/** No Manager thread, before the threads read lands. */
const NO_THREADS: readonly ManagerThreadView[] = [];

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
  readonly remindThread: (input: {
    readonly agentId: string;
    readonly thread: string;
    readonly until: number | null;
  }) => void;
}

/** The acts the feed reads through, each on its act's mutation. */
function useFeedActs(marks: InboxReadMarks): FeedActs {
  const { mutate: markAgent } = useMutation(actMutation(ACT_KIND.AGENTS_MARK_READ));
  const { mutate: remindThread } = useMutation(actMutation(ACT_KIND.AGENTS_REMIND_THREAD));

  return useMemo(
    () => ({
      marks,
      markAgent: (input) => markAgent(input),
      remindThread: (input) => remindThread(input),
    }),
    [marks, markAgent, remindThread],
  );
}

/** Reads an entry: its item or thread or agent marked read, and a reminder come due let go, since an item keeps no mark to read it past. */
function readEntry(entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>, acts: FeedActs): void {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      if (entry.unread) void acts.marks.onMark(entry.item, false, { quiet: true });

      if (entry.due) void acts.marks.onRemind(entry.item, null, { quiet: true });

      return;
    case FEED_ENTRY.MANAGER_THREAD: {
      const { thread } = entry;
      acts.markAgent({ agentId: thread.agentId, readMark: READ_MARK.READ, thread: thread.rootId });

      for (const { item } of entry.asks) {
        if (item.unread === true) void acts.marks.onMark(item, false, { quiet: true });

        // Note that only an ask whose reminder came due is let go of, so one still ahead stands.
        if (entry.dueAsks.includes(item.id)) void acts.marks.onRemind(item, null, { quiet: true });
      }

      return;
    }

    case FEED_ENTRY.AGENT_FAILED:
      acts.markAgent({ agentId: entry.agent.id, readMark: READ_MARK.READ });

      return;
    default:
      absurd(entry);
  }
}

/** Sets an entry's reminder: an item's through the Inbox, a Manager thread's on the thread. */
function remindEntry(
  entry: FeedTaskThread<InboxAnyHolder, InboxRow> | FeedManagerThread<InboxAnyHolder, InboxRow>,
  at: number,
  acts: FeedActs,
): void {
  if (entry.kind === FEED_ENTRY.TASK_THREAD) {
    void acts.marks.onRemind(entry.item, at);

    return;
  }

  acts.remindThread({ agentId: entry.thread.agentId, thread: entry.thread.rootId, until: at });
}

/** The Inbox's Remind me times, as a menu's actions, each saying when it comes due. */
function remindActions(onAt: (at: number) => void): MenuAction[] {
  const now = Date.now();

  return REMIND_TIMES.map((time) => ({
    label: time.label,
    detail: remindWords(time.at(now), now),
    onSelect: () => onAt(time.at(Date.now())),
  }));
}

/** Remind me at a card's head: the Inbox's own times. */
function RemindButton({ onAt }: { onAt: (at: number) => void }): React.JSX.Element {
  const menu = useMenu(true);

  return (
    <>
      <Tooltip label={REMIND_ME}>
        <IconButton
          icon={<AlarmClockIcon />}
          label={REMIND_ME}
          size={BUTTON_SIZE.COMPACT}
          {...menu.trigger()}
        />
      </Tooltip>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          replayUnmasked
          label={REMIND_ME}
          menu={menu.drawn}
          groups={[remindActions(onAt)]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

/** Mark as read at a card's head, as a check, while something of it is unread. */
function MarkReadButton({ onPress }: { onPress: () => void }): React.JSX.Element {
  return (
    <Tooltip label={FEED_WORDS.MARK_READ}>
      <IconButton
        icon={<CheckIcon />}
        label={FEED_WORDS.MARK_READ}
        size={BUTTON_SIZE.COMPACT}
        onClick={onPress}
      />
    </Tooltip>
  );
}

/** A card's head's end: where its reminder stands, Remind me where it takes one, and Mark as read while it is unread. */
function CardActions({
  entry,
  now,
  onRemind,
  onRead,
}: {
  entry: FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;
  now: number;
  onRemind: ((at: number) => void) | undefined;
  onRead: () => void;
}): React.JSX.Element {
  const reminder =
    entry.due || entry.remindAt !== undefined ? (
      <QuietWords>
        {entry.due ? FEED_WORDS.REMINDER : remindWords(entry.remindAt ?? now, now)}
      </QuietWords>
    ) : null;

  return (
    <>
      {reminder}
      {onRemind === undefined ? null : <RemindButton onAt={onRemind} />}
      {entry.unread ? <MarkReadButton onPress={onRead} /> : null}
    </>
  );
}

/** A message's actions in a card: View thread, and Mark unread from here. */
function MessageActs({
  onView,
  onMarkUnread,
}: {
  onView: () => void;
  onMarkUnread: () => void;
}): React.JSX.Element {
  return (
    <>
      <MessageAction label={FEED_WORDS.VIEW_THREAD} tooltip onClick={onView}>
        <MessageSquareTextIcon />
      </MessageAction>
      <MessageAction label={FEED_WORDS.MARK_UNREAD_FROM} tooltip onClick={onMarkUnread}>
        <MailIcon />
      </MessageAction>
    </>
  );
}

/** An agent's picture on its message: its glyph. */
function AgentAvatar(): React.JSX.Element {
  return (
    <GlyphSlot size={ICON_SIZE.LARGE}>
      <EntityGlyph kind={ENTITY_KIND.AGENT} />
    </GlyphSlot>
  );
}

/** A person's picture on their message, read against the workspace's members. */
function PersonAvatar({ who }: { who: { userId: string; name: string } | undefined }) {
  const person = usePerson(who);

  return <ActorRef actor={person} size={ACTOR_SIZE.CARD} faceOnly />;
}

/** A message's words, stopped at six lines with Show more where `clamp` asks, as Slack's Threads stops a long message. */
function Clamped({ clamp, children }: { clamp: boolean; children: ReactNode }): ReactNode {
  return clamp ? <LineClamp>{children}</LineClamp> : children;
}

/** The fold over a thread's earlier replies, lined up with the messages' words. */
function EarlierFold({ count, onOpen }: { count: number; onOpen: () => void }): ReactNode {
  if (count <= 0) return null;

  return (
    <div className="ps-channel-text">
      <ThreadReplies count={count} faces={[]} label={earlierWords(count)} onOpen={onOpen} />
    </div>
  );
}

/** The New rule over the first reply new to the reader, lined up with the messages' words. */
function NewRule(): React.JSX.Element {
  return (
    <div className="ps-channel-text">
      <ThreadRule count={1} label={FEED_WORDS.NEW} />
    </div>
  );
}

/** Whether a message of an item's thread is someone else's than the reader's. */
function othersItemMessage(message: InboxMessage, readerId: string | undefined): boolean {
  return message.author === INBOX_MESSAGE_AUTHOR.AGENT || message.member?.userId !== readerId;
}

/**
 * Where an item's card stands New among the replies it shows, by the
 * reply's place in `shown`: before the newest reply someone else wrote, and
 * only while the item is unread, since an item keeps no mark to read it
 * past; none where none is someone else's.
 */
function itemNewAt(
  shown: readonly InboxMessage[],
  unread: boolean,
  readerId: string | undefined,
): number | undefined {
  if (!unread) return undefined;

  const at = shown.findLastIndex((message) => othersItemMessage(message, readerId));

  return at < 0 ? undefined : at;
}

/**
 * Where a Manager thread's card stands New among the replies it shows: before
 * the first reply someone else wrote past the reader's mark; over every reply
 * shown where an earlier, folded one is what is unread; and never where the
 * root itself is new, or the thread is read.
 */
function threadNewAt(thread: ManagerThreadView, readerId: string | undefined): number | undefined {
  const { readThrough, root, replies, replyCount } = thread;

  if (readThrough === null || root.createdAt > readThrough) return undefined;

  const at = replies.findIndex(
    (reply) => reply.createdAt > readThrough && reply.authorUserId !== readerId,
  );

  if (at >= 0) return at;

  return thread.unread && replyCount > replies.length ? 0 : undefined;
}

/** What a task thread's card reads off its task and agent. */
function useItemPlace(holder: InboxAnyHolder, tasks: TasksControl): string {
  const task = useNamedTask(holderTask(holder)?.id, tasks.typedNames);

  return task?.name ?? holderName(holder);
}

/** One message of an item's thread in its card. */
function ItemMessage({
  item,
  message,
  agentLabel,
  agentAvatar,
  clamp,
  images,
  under,
  onView,
  onMarkUnread,
}: {
  item: InboxItem;
  message: InboxMessage;
  agentLabel: string;
  /** The item's agent's picture on its messages: a Manager's face, else the agent's glyph. */
  agentAvatar: ReactNode;
  clamp: boolean;
  images: Parameters<typeof MessageWords>[0]["images"];
  under?: ReactNode;
  onView: () => void;
  onMarkUnread: () => void;
}): React.JSX.Element {
  const byAgent = message.author === INBOX_MESSAGE_AUTHOR.AGENT;

  return (
    <ChannelMessage
      messageId={message.id}
      avatar={byAgent ? agentAvatar : <PersonAvatar who={message.member} />}
      name={byAgent ? agentLabel : (message.member?.name ?? agentLabel)}
      at={<Time at={message.createdAt} look={TIME_LOOK.DAY} />}
      actions={<MessageActs onView={onView} onMarkUnread={onMarkUnread} />}
      under={under}
    >
      <Clamped clamp={clamp}>
        <MessageWords itemId={item.id} message={message} images={images} />
      </Clamped>
    </ChannelMessage>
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
  readonly now: number;
}

/**
 * A task agent's Inbox thread as its card: its first message, the earlier
 * replies folded, New, its latest replies, and the Inbox's own box, the
 * item's ask standing as the Inbox's thread stands it: inside the box while
 * it waits on the reader, held still under its message while it waits on
 * someone else, and as answered once it is.
 */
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
  const { tasks, agents, acts, now } = doors;
  const { holder } = entry;
  const task = holderTask(holder);
  const readerId = tasks.me;
  const place = useItemPlace(holder, tasks);
  const { agents: listed } = useTaskListCollections();
  const row = useTaskListRow(listed, entry.item.agentId);
  const agentLabel = row === undefined ? holderName(holder) : agentName(row, agents.models);
  // Note that a Manager's own item, on no task, wears its Manager's face, as its chat does.
  const face = "agent" in holder ? holder.agent.face : undefined;

  const agentAvatar =
    face === undefined ? (
      <AgentAvatar />
    ) : (
      <ManagerFace face={face} size={MANAGER_FACE_SIZE.MESSAGE} />
    );

  // Note that the card reads its item off the account's feed, as the Inbox's list does, so it opens no read of its task's own.
  const inbox = useTaskInbox({
    taskId: task?.id,
    agentId: task === undefined ? entry.item.agentId : undefined,
    shown: false,
    waiting: false,
    readerId,
    agents,
  });

  const board = [...inbox.board.open, ...inbox.board.settled];
  const held = board.find((each) => each.id === entry.item.id);
  // Note that the card draws whichever of the feed's own item and the Inbox's read changed last, so neither a send here nor a read landing there is drawn over.
  const item = newerItem(held, whole);
  const [earlierOpen, setEarlierOpen] = useState(false);
  const scope = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);

  const openPlace = () => {
    readEntry(entry, acts);

    if (task === undefined) tasks.agentView.onOpen(entry.item.agentId);
    else tasks.onShowTask(task.id);
  };

  const markUnread = () => void acts.marks.onMark(entry.item, true);
  const thread = item?.thread ?? NO_MESSAGES;
  const [root, ...replies] = thread;
  const earlier = earlierOpen ? [] : replies.slice(0, Math.max(0, replies.length - LATEST_REPLIES));
  const shown = replies.slice(earlier.length);
  const newAt = itemNewAt(shown, entry.unread, readerId);
  const ask = item === undefined ? undefined : chatAskOf(item, readerId);
  const asking = openAskOf(thread);

  // Note that the ask stands under the message carrying it while it waits on someone else, and as answered once it is.
  const askedAt =
    ask?.kind === CHAT_ASK.OTHER
      ? asking?.message.id
      : ask?.kind === CHAT_ASK.ANSWERED
        ? thread.findLast((message) => message.ask?.status === INBOX_ASK_STATUS.ANSWERED)?.id
        : undefined;

  const askUnder =
    ask === undefined || ask.kind === CHAT_ASK.READER ? null : ask.kind === CHAT_ASK.ANSWERED ? (
      <AnsweredCard ask={ask.ask} title={ask.item.title} answers={ask.answers} />
    ) : (
      <HeldControls ask={ask.ask} title={ask.item.title} draft={inbox.draftOf(ask.item)} />
    );

  const wordsAlone =
    ask?.kind === CHAT_ASK.READER &&
    ask.ask.type === INBOX_ASK.ANSWER &&
    ask.ask.fields === undefined;

  const question =
    item === undefined || ask?.kind !== CHAT_ASK.READER || wordsAlone ? undefined : (
      <DraftQuestion pane={pane}>
        <AskControls
          ask={ask.ask}
          title={item.title}
          doors={{
            draft: inbox.draftOf(item),
            disabled: false,
            text: {
              self: item.agentId,
              agent: row,
              skills: agents.readSkills,
              keywords: agents.keywords,
              onEnter: () => sendFromPane(pane.current),
            },
            onDraft: (next) => inbox.onPicks(item, next),
          }}
        />
      </DraftQuestion>
    );

  const message = (each: InboxMessage, clamp: boolean) =>
    item === undefined ? null : (
      <ItemMessage
        key={each.id}
        item={item}
        message={each}
        agentLabel={agentLabel}
        agentAvatar={agentAvatar}
        clamp={clamp}
        images={inbox.images}
        under={each.id === askedAt ? askUnder : undefined}
        onView={openPlace}
        onMarkUnread={markUnread}
      />
    );

  return (
    <FeedCard
      place={place}
      onOpenPlace={openPlace}
      unread={entry.unread}
      actions={
        <CardActions
          entry={entry}
          now={now}
          onRemind={(at) => remindEntry(entry, at, acts)}
          onRead={() => readEntry(entry, acts)}
        />
      }
    >
      <div ref={scope} className="contents">
        {item === undefined ? null : (
          <InboxPictures itemId={item.id} control={inbox.images}>
            {root === undefined ? null : message(root, true)}
            <EarlierFold count={earlier.length} onOpen={() => setEarlierOpen(true)} />
            {shown.map((each, at) => (
              <div key={each.id} className="contents">
                {at === newAt ? <NewRule /> : null}
                {message(each, true)}
              </div>
            ))}
            {/* Note that the box is a live composer, drawn only while the card stands near the screen, since a long feed cannot hold one for every card. */}
            {near ? (
              <div ref={pane} className="min-w-0">
                <AskSends inbox={inbox} item={item} />
                <InboxAnswerBox
                  item={item}
                  readerId={readerId}
                  control={inbox}
                  agent={row}
                  agents={agents}
                  thread={thread}
                  controls={question}
                  skills={agents.readSkills}
                  keywords={agents.keywords}
                  replyScope={scope}
                  onUnarchiveAgent={() => agents.onArchive(item.agentId, false)}
                />
              </div>
            ) : null}
          </InboxPictures>
        )}
      </div>
    </FeedCard>
  );
}

/** One message of a Manager's thread in its card, its ask under it as the chat stands one. */
function ThreadMessageLine({
  thread,
  message,
  onView,
  onMarkUnread,
}: {
  thread: ManagerThreadView;
  message: ManagerThreadMessage;
  onView: () => void;
  onMarkUnread: () => void;
}): React.JSX.Element {
  const byManager = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
  const face = thread.managerFace;

  const avatar = byManager ? (
    face === null ? (
      <AgentAvatar />
    ) : (
      <ManagerFace face={face} size={MANAGER_FACE_SIZE.MESSAGE} />
    )
  ) : (
    <PersonAvatar
      who={
        message.authorUserId === null
          ? undefined
          : { userId: message.authorUserId, name: message.authorName }
      }
    />
  );

  return (
    <ChannelMessage
      messageId={message.id}
      avatar={avatar}
      name={message.authorName}
      at={<Time at={message.createdAt} look={TIME_LOOK.DAY} />}
      actions={<MessageActs onView={onView} onMarkUnread={onMarkUnread} />}
      under={
        <>
          <ChatMessageFiles message={message} />
          <ChatMessageAsk messageId={message.id} />
        </>
      }
      edited={message.editedAt !== null}
    >
      {message.text === "" ? null : (
        <LineClamp>
          <TranscriptWords text={message.text} />
        </LineClamp>
      )}
    </ChannelMessage>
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
  const { tasks, agents, acts, now } = doors;
  const { thread } = entry;
  const readerId = tasks.me;
  const { agents: listed } = useTaskListCollections();
  const manager = useTaskListRow(listed, thread.agentId);
  const scope = useRef<HTMLDivElement>(null);
  const pictures = useAgentPictureDoor(thread.agentId);

  // Note that the Manager's items are read off the account's feed, as its page reads them, so an answer here moves them there too.
  const inbox = useTaskInbox({
    taskId: undefined,
    agentId: thread.agentId,
    shown: tasks.shown,
    waiting: false,
    readerId,
    agents,
  });

  const { open, settled } = inbox.board;

  const asks: ManagerAsks | undefined = useMemo(
    () =>
      manager === undefined
        ? undefined
        : {
            byMessage: chatAsksByMessage([...open, ...settled], thread.agentId),
            inbox,
            agents,
            readerId,
            workspaceId: manager.workspaceId,
          },
    [manager, open, settled, thread.agentId, inbox, agents, readerId],
  );

  // Note that the Manager's page opens first, since a reveal lands on a chat already drawn, as a row of its ask opens it (`useOpenManagerAsk`).
  const viewThread = () => {
    readEntry(entry, acts);
    tasks.agentView.onOpen(thread.agentId);
    tasks.onRevealMessage(
      { kind: LINK_DESTINATION.MESSAGE, agentId: thread.agentId, messageId: thread.rootId },
      true,
    );
  };

  const openManager = () => {
    readEntry(entry, acts);
    tasks.agentView.onOpen(thread.agentId);
  };

  const markUnreadFrom = (message: ManagerThreadMessage) =>
    acts.markAgent({
      agentId: thread.agentId,
      readMark: READ_MARK.UNREAD,
      unreadFrom: { messageId: message.id, sentAt: message.createdAt },
      thread: thread.rootId,
    });

  const newAt = threadNewAt(thread, readerId);
  const earlier = thread.replyCount - thread.replies.length;
  const messages = [thread.root.id, ...thread.replies.map((reply) => reply.id)];

  const line = (message: ManagerThreadMessage) => (
    <ThreadMessageLine
      key={message.id}
      thread={thread}
      message={message}
      onView={viewThread}
      onMarkUnread={() => markUnreadFrom(message)}
    />
  );

  return (
    <FeedCard
      place={
        thread.managerTitle ?? (manager === undefined ? "" : agentName(manager, agents.models))
      }
      onOpenPlace={openManager}
      unread={entry.unread}
      actions={
        <CardActions
          entry={entry}
          now={now}
          onRemind={(at) => remindEntry(entry, at, acts)}
          onRead={() => readEntry(entry, acts)}
        />
      }
    >
      <ManagerAsksProvider value={asks}>
        {/* Note that the messages' kept pictures are read through the Manager's own, as its chat reads them. */}
        <AgentPicturesProvider value={pictures}>
          <div ref={scope} className="contents">
            {line(thread.root)}
            <EarlierFold count={earlier} onOpen={viewThread} />
            {thread.replies.map((reply, at) => (
              <div key={reply.id} className="contents">
                {at === newAt ? <NewRule /> : null}
                {line(reply)}
              </div>
            ))}
          </div>
        </AgentPicturesProvider>
        {/* Note that the box is drawn only while the card stands near the screen, as a task thread's is. */}
        {manager === undefined || !near ? null : (
          <ManagerThreadBox
            agent={manager}
            control={agents}
            shown={false}
            root={thread.rootId}
            messages={messages}
            replyScope={scope}
          />
        )}
      </ManagerAsksProvider>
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
  const { tasks, agents, acts, now } = doors;
  const { agent } = entry;
  const task = useNamedTask(agent.taskId ?? undefined, tasks.typedNames);
  const label = agentName(agent, agents.models);

  const open = () => {
    readEntry(entry, acts);

    if (agent.taskId === null) tasks.agentView.onOpen(agent.id);
    else tasks.onShowAgent(agent.taskId, agent.id);
  };

  return (
    <FeedCard
      place={task?.name ?? label}
      onOpenPlace={open}
      unread={entry.unread}
      actions={
        <CardActions
          entry={entry}
          now={now}
          onRemind={undefined}
          onRead={() => readEntry(entry, acts)}
        />
      }
    >
      <ChannelMessage
        messageId={agent.id}
        avatar={<AgentAvatar />}
        name={label}
        at={<Time at={entry.failedAt} look={TIME_LOOK.DAY} />}
        actions={
          <MessageActs
            onView={open}
            onMarkUnread={() => acts.markAgent({ agentId: agent.id, readMark: READ_MARK.UNREAD })}
          />
        }
      >
        <QuietWords>{FEED_WORDS.AGENT_FAILED}</QuietWords>
      </ChannelMessage>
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

  useEffect(() => {
    if (near) onNear?.();
  }, [near, onNear]);

  return (
    <div ref={place} data-feed-key={entry.key}>
      <FeedEntryCard entry={entry} whole={whole} doors={doors} near={near} />
    </div>
  );
});

/** The feed's cards, one under another. */
function FeedCards({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="inbox-feed-cards flex min-w-0 flex-col gap-tight-gap">{children}</div>;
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
  /** Draws the head Unreads and Mark all as read stand in, at its end; none draws them in a row of their own over the cards. */
  head?: ((actions: ReactNode) => ReactNode) | undefined;
  /** Whether the head is a phone's, whose corners fit glyphs alone: Unreads is a glyph toggle named with its count. */
  phone?: boolean | undefined;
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
}: InboxFeedProps): React.JSX.Element {
  const now = useMinute();
  const readerId = tasks.me;
  const threadsRead = useQuery(managerThreadsQuery(readerId));
  const managerWorkspaces = useManagerWorkspaces();
  const allFailed = useFailedAgents();
  const acts = useFeedActs(marks);
  const allThreads = threadsRead.data?.threads ?? NO_THREADS;

  // Note that the threads and failures are the account's, every workspace's, so they are kept to the one the Inbox lists, as its items are.
  const threads = useMemo(
    () =>
      workspaceId === undefined
        ? allThreads
        : allThreads.filter((thread) => managerWorkspaces.get(thread.agentId) === workspaceId),
    [allThreads, managerWorkspaces, workspaceId],
  );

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

  // The order held since the feed opened, and the cards Unreads listed, each kept for the next delivery.
  // Note that the order is held only once every read the feed draws from has landed, so a read landing late is laid in by its activity rather than standing first as new.
  const landed = !reading && !threadsRead.isPending;
  const held = useRef<FeedOrder | undefined>(undefined);

  const ordered = useMemo(
    () => feedOrder(landed ? held.current : undefined, entries),
    [landed, entries],
  );

  const [unreadsOnly, setUnreadsOnly] = useState(false);
  const heldUnreads = useRef<readonly string[]>([]);

  // Note that the card a link asked for is the reader's to see though Unreads would leave it out.
  const focusKey = focus === undefined ? undefined : entryHolding(ordered.entries, focus)?.key;

  const listed = useMemo(
    () =>
      unreadsOnly
        ? feedUnreads(
            ordered.entries,
            focusKey === undefined ? heldUnreads.current : [...heldUnreads.current, focusKey],
          )
        : undefined,
    [unreadsOnly, ordered, focusKey],
  );

  useLayoutEffect(() => {
    held.current = landed ? ordered.order : undefined;
    heldUnreads.current = listed?.held ?? [];
  });

  const cards = listed?.entries ?? ordered.entries;
  const unread = feedUnreadCount(ordered.entries);
  // The cards drawn: the first pages, and as far down as the card a link asked for, however far it stands.
  const [paged, setPaged] = useState(FEED_PAGE);
  const focusAt = focusKey === undefined ? -1 : cards.findIndex((entry) => entry.key === focusKey);

  // Note that the cards down to the one a link asked for count as drawn pages, so the next page follows it and they stay drawn once the link lets go.
  if (focusAt >= paged) setPaged(focusAt + 1);
  const drawn = cards.slice(0, Math.max(paged, focusAt + 1));
  const nextPage = useCallback(() => setPaged((count) => count + FEED_PAGE), []);

  const toggleUnreads = () => {
    heldUnreads.current = [];
    setUnreadsOnly((was) => !was);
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

  const headActions = (
    <>
      {phone ? (
        <IconButton
          icon={<MailIcon />}
          label={unreadsLabel(unread)}
          size={BUTTON_SIZE.COMPACT}
          pressed={unreadsOnly}
          onClick={toggleUnreads}
        />
      ) : (
        <Button
          variant={BUTTON_VARIANT.QUIET}
          size={BUTTON_SIZE.COMPACT}
          pressed={unreadsOnly}
          trailing={unread === 0 ? undefined : String(unread)}
          onClick={toggleUnreads}
        >
          {FEED_WORDS.UNREADS}
        </Button>
      )}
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
    () => ({ tasks, agents, acts, now }),
    [tasks, agents, acts, now],
  );

  const stream = useRef<HTMLDivElement>(null);
  const focused = useRef<string | undefined>(undefined);

  // Note that the card a link asked for is brought to the middle of the feed's own scroller once, as it lands, so the reader meets the item the link named.
  useLayoutEffect(() => {
    const lines = stream.current;

    if (!landed || focusKey === undefined || focused.current === focusKey || lines === null) return;

    const card = [...lines.querySelectorAll<HTMLElement>("[data-feed-key]")].find(
      (each) => each.dataset.feedKey === focusKey,
    );

    if (card === undefined) return;
    focused.current = focusKey;
    centerWithin(lines, card);
  });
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
      <div ref={stream} className="inbox-feed-stream min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-page-measure flex-col px-list-inset pb-list-inset">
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
          {waiting && !readFailed ? (
            <InboxFeedSkeleton />
          ) : cards.length === 0 ? (
            readFailed ? null : (
              <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />}>
                {unreadsOnly ? FEED_WORDS.NOTHING_UNREAD : FEED_WORDS.NOTHING}
              </EmptyState>
            )
          ) : (
            <FeedCards>
              {drawn.map((entry, at) => (
                <FeedSlot
                  key={entry.key}
                  entry={entry}
                  whole={whole}
                  doors={doors}
                  onNear={
                    at === drawn.length - 1 && drawn.length < cards.length ? nextPage : undefined
                  }
                />
              ))}
            </FeedCards>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A Manager's page's Inbox tab as the feed narrowed to that Manager: its
 * chat's threads the reader is in, and its own Inbox items, read as its page
 * reads them (`inbox`), with Unreads and Mark all as read in a row of their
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
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  /** The Manager's item the page asked for, whose card the feed brings into view; none asks for none. */
  focus?: string | undefined;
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

  const groups = useMemo(
    () => [{ holder, items: [...open, ...settled].map(inboxRowOf) }],
    [holder, open, settled],
  );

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
    />
  );
}
