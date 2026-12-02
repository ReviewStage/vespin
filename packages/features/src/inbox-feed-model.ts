/**
 * inbox-feed-model.ts -- the Inbox as one feed: every thread the reader is in, one entry each, newest activity first, in an order that holds while the reader stays on it.
 *
 * An entry is one of three kinds (`FEED_ENTRY`):
 *
 * - A task agent's Inbox thread, an item the reader's Inbox reads that is
 *   theirs (`readersItem`): it waits on them, or on nobody.
 * - A Manager's chat thread the reader is in (`manager-threads-live.ts`),
 *   with every Inbox item its Manager keyed by one of the thread's
 *   messages (`chatAskMessage`) folded into it, so an ask in a thread is one
 *   entry, not two: by its root, its latest replies, or an older reply the
 *   read carries because an ask is keyed by it (`askedEarlier`). A
 *   Manager's item keyed by a message the read does not hold (one of a
 *   thread the reader is not in, or from a service before those) stands as
 *   an entry of its own.
 * - An agent the reader started that failed (`AGENT_STATUS.FAILED`), at the
 *   end of its newest turn, read by the reader's agent read mark
 *   (`read-mark.ts`). It is the one activity the client reads without new
 *   storage.
 *
 * Every entry says when it was last active, whether it is unread, whether
 * it needs the reader (`need`, below), and where the reader's reminder on
 * it stands: still ahead (`remindAt`), or
 * come due (`due`), which reads it unread and as active when it came due,
 * so a fresh order lists it first. A thread's reminder that came due reads
 * unread until the reader reads the thread after it; an item carries no
 * such mark, so its reminder reads unread until the reader clears it.
 * Reading an entry, by viewing its card or opening it, does both, as
 * Slack's Threads settles a reminder seen (`feedEntryRead`): it moves the
 * thread's mark and lets go of each item's reminder come due, while one
 * still ahead stands and an open ask still waits.
 *
 * The order (`feedOrder`) is the newest activity first as the reader comes,
 * and holds from then on: an entry read or written on in place keeps its
 * place, one whose reminder came due since stands first, and an entry new
 * to the feed is laid in by its activity. Unreads (`feedUnreads`) narrows it to what is
 * unread, keeping an entry read while it stands. Both hold plain values a
 * client keeps between deliveries (a ref, a state), keys alone.
 *
 * What needs the reader is what Slack's badge counts, read once here so the
 * Inbox's count and the cards it marks are the same entries
 * (`feedNeedsYouCount`): an open ask waiting on them, a task thread's or one
 * folded into a Manager thread, while no reminder of theirs puts it off; an
 * unread message someone else wrote that mentions them by their person link
 * (a Manager thread's by the service's `mentionsUnread`, else the replies its
 * row carries);
 * and a reminder of theirs come due. Each entry counts once, whatever of it
 * needs them. A plain unread reply, a notice that asks nothing, and an
 * agent's failure read unread and are counted by Unreads alone. An app's
 * badge reads both (`feedBadge`): the count where anything needs the reader,
 * else a dot where anything is unread.
 *
 * It reads no DOM and no React, so the panel and the iPhone draw the same
 * feed from it.
 */

import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "./agent-wire.js";
import { type InboxFields, type InboxRow, threadNeedsReader } from "./inbox-digest.js";
import {
  holderRepository,
  holderWorkspaceId,
  INBOX_SETTLED_STANDING,
  type InboxAnyHolder,
  inboxItemAtNow,
  inboxSettledStanding,
  isUnread,
  readersItem,
} from "./inbox-list-model.js";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxPerson,
  inboxWaitsOn,
} from "./inbox-wire.js";
import { chatAskMessage } from "./manager-chat-ask.js";
import type { ManagerThreadMessage, ManagerThreadView } from "./manager-threads-live.js";
import { MENTION_KIND, mentionsIn } from "./mention-link.js";
import { readsUnread } from "./read-mark.js";

/** What an entry of the feed is. */
export const FEED_ENTRY = {
  /** A task agent's Inbox thread, or a Manager's item standing apart from its chat's threads. */
  TASK_THREAD: "task-thread",
  /** A Manager's chat thread, its asks folded into it. */
  MANAGER_THREAD: "manager-thread",
  /** An agent the reader started that failed. */
  AGENT_FAILED: "agent-failed",
} as const;

export type FeedEntryKind = (typeof FEED_ENTRY)[keyof typeof FEED_ENTRY];

/** Why an entry needs the reader, the first that holds in this order where several do (the module's head). */
export const FEED_NEED = {
  /** An open ask of it waits on them. */
  ASK: "ask",
  /** An unread message of it someone else wrote mentions them. */
  MENTION: "mention",
  /** Their reminder on it came due. */
  REMINDER: "reminder",
} as const;

export type FeedNeed = (typeof FEED_NEED)[keyof typeof FEED_NEED];

/** What a card that needs the reader is marked with, on every client, by why. */
export const FEED_NEED_WORDS = {
  [FEED_NEED.ASK]: "Asked you",
  [FEED_NEED.MENTION]: "Mentioned you",
  [FEED_NEED.REMINDER]: "Reminder",
} as const satisfies Record<FeedNeed, string>;

/** Where the asks of one thread stand for the reader, as a Manager's chat marks the thread under its root (`threadAskStanding`). */
const THREAD_ASK = {
  /** An ask of it waits on the reader: the feed's needs-you ask (`FEED_NEED.ASK`). */
  NEEDS_YOU: "needs-you",
  /** An ask of it stands open and waits on another member. */
  WAITING_ON: "waiting-on",
  /** Its asks were answered. */
  ANSWERED: "answered",
  /** Its asks were resolved by a member without an answer, none answered. */
  RESOLVED: "resolved",
} as const;

export type ThreadAskStanding =
  | { readonly kind: typeof THREAD_ASK.NEEDS_YOU }
  | { readonly kind: typeof THREAD_ASK.WAITING_ON; readonly waitsOn: InboxPerson }
  | { readonly kind: typeof THREAD_ASK.ANSWERED }
  | { readonly kind: typeof THREAD_ASK.RESOLVED };

/** What a thread's mark says of where its asks stand, on every client. */
const THREAD_ASK_WORDS = {
  ANSWERED: "Answered",
  RESOLVED: INBOX_SETTLED_STANDING.RESOLVED,
} as const;

/** Words for whom an ask waits on: "Waiting on Grace Hopper". */
export function waitingOnWords(name: string): string {
  return `Waiting on ${name}`;
}

/** A reminder come due as a card's head says it, in its reason's place: when it was for, where known. */
export interface FeedReminderMark {
  readonly at?: number;
  /** Removes the entry's reminders that came due, which the mark's × presses; none draws no ×. */
  readonly onRemove?: () => void;
}

/** The reminder a card's head says where a reminder come due is why the entry needs the reader (`FEED_NEED.REMINDER`), with when it was for and the act its × removes them by (`onRemove`), where given; none where something else is, or nothing. */
export function feedReminderMark(
  entry: {
    readonly need?: FeedNeed | undefined;
    readonly dueAt?: number | undefined;
  },
  onRemove?: (() => void) | undefined,
): FeedReminderMark | undefined {
  if (entry.need !== FEED_NEED.REMINDER) return undefined;

  return {
    ...(entry.dueAt === undefined ? undefined : { at: entry.dueAt }),
    ...(onRemove === undefined ? undefined : { onRemove }),
  };
}

/** What a card's fold of its earlier replies says: "1 earlier reply", "12 earlier replies", or "Earlier replies" where the read does not say how many. */
export function earlierRepliesWords(count: number | undefined): string {
  if (count === undefined) return "Earlier replies";

  return count === 1 ? "1 earlier reply" : `${count} earlier replies`;
}

/** What every entry says of itself, whatever it is. */
interface FeedStanding {
  /** The entry's own id: its item's, its thread root's `seq`, or its agent's, which no two entries share. */
  readonly key: string;
  /** When it was last active, a reminder come due counting as activity, in epoch milliseconds. */
  readonly activityAt: number;
  /** Whether something of it is new to the reader, or its reminder came due. */
  readonly unread: boolean;
  /** When the reader's reminder on it comes due, while that is still ahead; absent otherwise. */
  readonly remindAt?: number;
  /** Whether the reader's reminder on it came due and they have not read it since. */
  readonly due: boolean;
  /** When the reminder that came due was for, while it stands due, as its card says it after Reminder; absent otherwise. */
  readonly dueAt?: number;
  /** Why it needs the reader, which the Inbox counts and its card is marked by; absent where nothing of it does. */
  readonly need?: FeedNeed;
}

/** One Inbox item as the feed holds it: the item, as it stands for the reader now, and what holds it. */
export interface FeedItem<Holder, Item extends InboxRow> {
  readonly holder: Holder;
  readonly item: Item;
}

/** A task agent's Inbox thread, or a Manager's item standing apart. */
export interface FeedTaskThread<Holder, Item extends InboxRow>
  extends FeedStanding,
    FeedItem<Holder, Item> {
  readonly kind: typeof FEED_ENTRY.TASK_THREAD;
}

/** An Inbox item whose reminder came due, and the instant it came due at, which letting it go names so a reminder set again since stands. */
export interface FeedDueItem<Item> {
  readonly item: Item;
  readonly dueAt: number;
}

/** A Manager's chat thread, with the Inbox items its Manager keyed by its messages, the oldest posted first. */
export interface FeedManagerThread<Holder, Item extends InboxRow> extends FeedStanding {
  readonly kind: typeof FEED_ENTRY.MANAGER_THREAD;
  readonly thread: ManagerThreadView;
  readonly asks: readonly FeedItem<Holder, Item>[];
  /** The asks among them whose reminder came due, by id, each with the instant it came due at, which reading the entry lets go of (the module's head). */
  readonly dueAsks: readonly { readonly itemId: string; readonly dueAt: number }[];
}

/** What the feed reads of an agent the task list carries. */
export type FeedAgent = Pick<
  ListedAgent,
  | "id"
  | "taskId"
  | "title"
  | "kind"
  | "status"
  | "startedBy"
  | "settledAt"
  | "archivedAt"
  | "readThrough"
  | "markedUnread"
>;

/** An agent the reader started that failed, as of the end of its newest turn. */
export interface FeedAgentFailed<Agent extends FeedAgent = FeedAgent> extends FeedStanding {
  readonly kind: typeof FEED_ENTRY.AGENT_FAILED;
  readonly agent: Agent;
  /** When its failed turn ended. */
  readonly failedAt: number;
}

/** Where a thread's words read their links: the workspace a pull request's or an issue's standing is read through, and the repository a link is named against. */
export interface FeedThreadPlace {
  readonly workspaceId: string;
  readonly repository: string | null;
}

/** One entry of the feed. */
export type FeedEntry<
  Holder = InboxAnyHolder,
  Item extends InboxRow = InboxRow,
  Agent extends FeedAgent = FeedAgent,
> = FeedTaskThread<Holder, Item> | FeedManagerThread<Holder, Item> | FeedAgentFailed<Agent>;

/** What the feed is read from. */
export interface FeedSources<Holder, Item extends InboxRow, Agent extends FeedAgent> {
  /** The reader's Inbox, by what holds each item: a task, or an agent on no task (`InboxGroup`); the feed only hands each holder on, so a count may name none. */
  readonly groups: readonly { readonly holder: Holder; readonly items: readonly Item[] }[];
  /** The Manager chat threads the reader is in, as the threads read delivers them. */
  readonly threads: readonly ManagerThreadView[];
  /** The agents the task list carries, of which those the reader started that failed are entries. */
  readonly agents: readonly Agent[];
  /** The signed-in account's id; none reads every item as theirs and no agent as started by them. */
  readonly readerId: string | undefined;
  readonly now: number;
  /** The Manager the feed is narrowed to, as its page's Inbox tab draws it: its threads and items alone, and no agent's failure; none narrows nothing. */
  readonly managerId?: string | undefined;
}

/** A reminder as it stands at `now` for an entry last active at `activityAt`: still ahead (`remindAt`), or come due, and when it was for (`dueAt`). */
interface ReminderStanding {
  readonly activityAt: number;
  readonly remindAt?: number;
  readonly due: boolean;
  readonly dueAt?: number;
}

/** Where a Manager thread's reminder stands at `now`: none where a change since it was set ended it, ahead, or come due and unread until the thread is read after it. */
function threadReminder(thread: ManagerThreadView, now: number): ReminderStanding {
  const { remindAt, remindThrough, lastActivityAt, readThrough } = thread;
  const ended = remindThrough !== null && lastActivityAt > remindThrough;

  if (remindAt === null || ended) return { activityAt: lastActivityAt, due: false };

  if (remindAt > now) return { activityAt: lastActivityAt, remindAt, due: false };

  const due = readThrough === null || readThrough < remindAt;

  return due
    ? { activityAt: Math.max(lastActivityAt, remindAt), due, dueAt: remindAt }
    : { activityAt: Math.max(lastActivityAt, remindAt), due };
}

/** Whether a Manager thread's own reminder came due at `now` and the reader has not read the thread since, as its feed entry weighs it, apart from its asks'. */
export function threadReminderDue(thread: ManagerThreadView, now: number): boolean {
  return threadReminder(thread, now).due;
}

/** Where an item's reminder stands at `now`: ahead, or come due, which reads it unread until it is cleared (the module's head). */
function itemReminder(item: InboxFields, now: number): ReminderStanding {
  // Note that `inboxItemAtNow` moves an item whose reminder came due to when it did.
  const { updatedAt } = inboxItemAtNow(item, now);
  const { remindAt } = item;

  if (remindAt === undefined) return { activityAt: updatedAt, due: false };

  return remindAt > now
    ? { activityAt: updatedAt, remindAt, due: false }
    : { activityAt: updatedAt, due: true, dueAt: remindAt };
}

/** A reminder's standing as an entry carries it, `remindAt` only while it is ahead and `dueAt` only while it stands due. */
function reminderFields(
  reminder: ReminderStanding,
): Pick<FeedStanding, "remindAt" | "due" | "dueAt"> {
  const { remindAt, due, dueAt } = reminder;

  return {
    due,
    ...(remindAt === undefined ? undefined : { remindAt }),
    ...(due && dueAt !== undefined ? { dueAt } : undefined),
  };
}

/** Whether the words mention the reader by their person link, as the service reads a mention that brings them into a thread. */
function mentionsReader(text: string, readerId: string): boolean {
  return mentionsIn(text, null).some(
    ({ mention }) => mention.kind === MENTION_KIND.PERSON && mention.userId === readerId,
  );
}

/** Whether an open ask of the item waits on the reader at `now`, no reminder of theirs still ahead putting it off. */
function askWaitsOnReader(item: InboxRow, readerId: string | undefined, now: number): boolean {
  const putOff = item.remindAt !== undefined && item.remindAt > now;

  return threadNeedsReader(item, readerId) && !putOff;
}

/**
 * Where the asks among a thread's items stand for the reader at `now`, the
 * first that holds: one waits on them (the feed's needs-you ask, read by the
 * same rule, so the chat, the feed, and the Inbox's count agree); one stands
 * open and waits on another member; one was answered; one was resolved by
 * a member without an answer, as the Inbox's row says it. None where the thread
 * holds no ask, or one still open is the reader's own but put off or its
 * agent's turn, which an earlier ask answered does not stand for.
 */
export function threadAskStanding(
  items: readonly InboxRow[],
  readerId: string | undefined,
  now: number,
): ThreadAskStanding | undefined {
  if (items.some((item) => askWaitsOnReader(item, readerId, now))) {
    return { kind: THREAD_ASK.NEEDS_YOU };
  }

  const open = items.filter(
    (item) => item.status === INBOX_STATUS.OPEN && item.digest.openAsks.length > 0,
  );

  for (const item of open) {
    const waitsOn = inboxWaitsOn(item);

    if (waitsOn !== undefined && waitsOn.userId !== readerId) {
      return { kind: THREAD_ASK.WAITING_ON, waitsOn };
    }
  }

  // Note that an ask still open, the reader's own but put off or its agent's turn, leaves the thread unanswered, whatever an earlier ask of it was answered.
  const answered = items.some((item) => item.status === INBOX_STATUS.ANSWERED);

  if (open.length > 0) return undefined;

  if (answered) return { kind: THREAD_ASK.ANSWERED };

  const resolved = items.some(
    (item) =>
      item.status === INBOX_STATUS.CLOSED &&
      inboxSettledStanding(item) === INBOX_SETTLED_STANDING.RESOLVED,
  );

  return resolved ? { kind: THREAD_ASK.RESOLVED } : undefined;
}

/** Whether a Manager thread's message the read carries is unread for the reader and mentions them: someone else's, past their mark of the thread. */
function threadMessageMentions(
  message: ManagerThreadMessage,
  readThrough: number | null,
  readerId: string,
): boolean {
  return (
    (readThrough === null || message.createdAt > readThrough) &&
    message.authorUserId !== readerId &&
    mentionsReader(message.text, readerId)
  );
}

/**
 * Whether an unread item's newest message is a member's other than the
 * reader's that mentions them. Note that an item keeps no mark of how far
 * the reader read it, so only its newest message is read: an older mention,
 * read or not, would otherwise count again each time a plain reply makes the
 * item unread.
 */
function itemMentions(item: InboxRow, readerId: string): boolean {
  const newest = item.digest.tail.at(-1);

  return (
    isUnread(item) &&
    newest !== undefined &&
    newest.author === INBOX_MESSAGE_AUTHOR.MEMBER &&
    newest.member?.userId !== readerId &&
    mentionsReader(newest.text, readerId)
  );
}

/** What of an entry needs the reader, each reason apart, which `needFields` reads the first of. */
interface FeedNeeds {
  readonly ask: boolean;
  readonly mention: boolean;
  readonly due: boolean;
}

/** The first need of an entry that holds, in `FEED_NEED`'s order, as the entry carries it: none where none holds. */
function needFields(needs: FeedNeeds): Pick<FeedStanding, "need"> {
  if (needs.ask) return { need: FEED_NEED.ASK };

  if (needs.mention) return { need: FEED_NEED.MENTION };

  return needs.due ? { need: FEED_NEED.REMINDER } : {};
}

/** Each Manager thread by its Manager, then by the id of every message of it the read holds, its root and its latest replies. */
function threadsByMessage(
  threads: readonly ManagerThreadView[],
): ReadonlyMap<string, ReadonlyMap<string, ManagerThreadView>> {
  const byAgent = new Map<string, Map<string, ManagerThreadView>>();

  for (const thread of threads) {
    const byMessage = byAgent.get(thread.agentId) ?? new Map<string, ManagerThreadView>();

    for (const message of [thread.root, ...thread.askedEarlier, ...thread.replies])
      byMessage.set(message.id, thread);
    byAgent.set(thread.agentId, byMessage);
  }

  return byAgent;
}

/** What of a Manager thread needs the reader at `now`: its asks (`threadAskStanding`), a mention of them, and a reminder come due, the thread's own or an ask's; the thread's row is none where the threads read holds none of it. */
function managerThreadNeeds(
  thread: ManagerThreadView | undefined,
  asks: readonly InboxRow[],
  readerId: string | undefined,
  now: number,
): FeedNeeds {
  // Note that the reader's reminder on the thread, its card's Remind me, puts off all of it, its folded asks too, until it comes due.
  if (thread !== undefined && threadReminder(thread, now).remindAt !== undefined) {
    return { ask: false, mention: false, due: false };
  }

  const ask = threadAskStanding(asks, readerId, now)?.kind === THREAD_ASK.NEEDS_YOU;

  // Note that the service reads every reply for a mention (`mentionsUnread`), so the replies the row carries are read only where a service before it answered none.
  const mention =
    thread !== undefined &&
    readerId !== undefined &&
    (thread.mentionsUnread ??
      [thread.root, ...thread.replies].some((message) =>
        threadMessageMentions(message, thread.readThrough, readerId),
      ));

  const due =
    (thread !== undefined && threadReminder(thread, now).due) ||
    asks.some((item) => itemReminder(item, now).due);

  return { ask, mention, due };
}

/**
 * Why a Manager thread needs the reader at `now`, as the feed's card of it
 * says and the Inbox counts it: an ask of it waiting on them, a mention of
 * them, a reminder come due, the first that holds; none where nothing of it
 * does. A Manager's chat marks its thread by it too, so the chat and the
 * feed agree. `thread` is the thread's row as the threads read holds it,
 * none where it holds none of it, which leaves its asks alone to read.
 */
function managerThreadNeed(
  thread: ManagerThreadView | undefined,
  asks: readonly InboxRow[],
  readerId: string | undefined,
  now: number,
): FeedNeed | undefined {
  return needFields(managerThreadNeeds(thread, asks, readerId, now)).need;
}

/** What a Manager thread's mark says, after its summary or its rule: why it needs the reader, or where its asks stand, and whether the words need the reader, which every client draws in its attention ink, the rest muted. */
export interface ThreadReason {
  readonly words: string;
  readonly needsReader: boolean;
}

/**
 * A Manager thread's mark at `now`, as every client's chat draws it under its
 * root and over its replies: why it needs the reader by the feed's own rule
 * (`managerThreadNeed`), so the chat marks a thread exactly where the Inbox
 * counts it; else where its asks stand (`threadAskStanding`), muted; none
 * where it needs nothing and asks nothing.
 */
export function managerThreadReason(
  thread: ManagerThreadView | undefined,
  asks: readonly InboxRow[],
  readerId: string | undefined,
  now: number,
): ThreadReason | undefined {
  const need = managerThreadNeed(thread, asks, readerId, now);

  if (need !== undefined) return { words: FEED_NEED_WORDS[need], needsReader: true };

  const standing = asks.length === 0 ? undefined : threadAskStanding(asks, readerId, now);

  switch (standing?.kind) {
    case THREAD_ASK.WAITING_ON:
      return { words: waitingOnWords(standing.waitsOn.name), needsReader: false };
    case THREAD_ASK.ANSWERED:
      return { words: THREAD_ASK_WORDS.ANSWERED, needsReader: false };
    case THREAD_ASK.RESOLVED:
      return { words: THREAD_ASK_WORDS.RESOLVED, needsReader: false };
    default:
      return undefined;
  }
}

/** A Manager thread's entry, its asks folded in: active and unread as the thread or any of its asks is. */
function managerEntry<Holder, Item extends InboxRow>(
  thread: ManagerThreadView,
  asks: readonly FeedItem<Holder, Item>[],
  readerId: string | undefined,
  now: number,
): FeedManagerThread<Holder, Item> {
  const reminder = threadReminder(thread, now);
  const asked = asks.map(({ item }) => itemReminder(item, now));
  const activityAt = Math.max(reminder.activityAt, ...asked.map((each) => each.activityAt));
  const due = reminder.due || asked.some((each) => each.due);

  // Note that the thread and each of its asks keep a reminder of their own, so the entry's is the earliest still ahead of them all.
  const ahead = [reminder, ...asked].flatMap((each) =>
    each.remindAt === undefined ? [] : [each.remindAt],
  );

  const remindAt = ahead.length === 0 ? undefined : Math.min(...ahead);

  // Note that the card says the newest of the reminders that came due, the one that brought it back last.
  const cameDue = [reminder, ...asked].flatMap((each) =>
    each.due && each.dueAt !== undefined ? [each.dueAt] : [],
  );

  const dueAt = cameDue.length === 0 ? undefined : Math.max(...cameDue);

  return {
    kind: FEED_ENTRY.MANAGER_THREAD,
    key: String(thread.rootSeq),
    activityAt,
    unread: thread.unread || due || asks.some(({ item }) => isUnread(item)),
    ...reminderFields({
      activityAt,
      due,
      ...(remindAt === undefined ? undefined : { remindAt }),
      ...(dueAt === undefined ? undefined : { dueAt }),
    }),
    ...needFields(
      managerThreadNeeds(
        thread,
        asks.map(({ item }) => item),
        readerId,
        now,
      ),
    ),
    thread,
    asks: asks.map(({ holder, item }) => ({ holder, item: inboxItemAtNow(item, now) })),
    dueAsks: asks.flatMap(({ item }, at) =>
      asked[at]?.due === true && item.remindAt !== undefined
        ? [{ itemId: item.id, dueAt: item.remindAt }]
        : [],
    ),
  };
}

/** An item's entry, as it stands for the reader at `now`. */
function itemEntry<Holder, Item extends InboxRow>(
  holder: Holder,
  item: Item,
  readerId: string | undefined,
  now: number,
): FeedTaskThread<Holder, Item> {
  const reminder = itemReminder(item, now);

  return {
    kind: FEED_ENTRY.TASK_THREAD,
    key: item.id,
    activityAt: reminder.activityAt,
    unread: isUnread(item) || reminder.due,
    ...reminderFields(reminder),
    ...needFields({
      ask: askWaitsOnReader(item, readerId, now),
      // Note that a reminder still ahead puts off a mention as it puts off an ask, though the item still reads unread.
      mention:
        readerId !== undefined && reminder.remindAt === undefined && itemMentions(item, readerId),
      due: reminder.due,
    }),
    holder,
    item: inboxItemAtNow(item, now),
  };
}

/**
 * Whether an agent's failure is the reader's to hear of: a coder they
 * started, failed, not archived, whose failed turn ended.
 */
function failedForReader(
  agent: FeedAgent,
  readerId: string | undefined,
): agent is FeedAgent & {
  readonly settledAt: number;
} {
  return (
    readerId !== undefined &&
    agent.kind !== AGENT_KIND.MANAGER &&
    agent.status === AGENT_STATUS.FAILED &&
    agent.startedBy?.userId === readerId &&
    agent.archivedAt === undefined &&
    agent.settledAt !== undefined
  );
}

/**
 * The agents the reader started that failed, as the feed lists them: each
 * at the end of its failed turn, unread past the reader's agent read mark
 * (`readsUnread`), an agent carrying no mark reading read. It has no
 * reminder.
 */
export function feedFailedAgents<Agent extends FeedAgent>(
  agents: readonly Agent[],
  readerId: string | undefined,
): readonly FeedAgentFailed<Agent>[] {
  return agents.flatMap((agent) => {
    if (!failedForReader(agent, readerId)) return [];

    const mark = {
      ...(agent.readThrough === undefined ? undefined : { readThrough: agent.readThrough }),
      ...(agent.markedUnread === undefined ? undefined : { markedUnread: agent.markedUnread }),
    };

    return [
      {
        kind: FEED_ENTRY.AGENT_FAILED,
        key: agent.id,
        activityAt: agent.settledAt,
        unread: readsUnread(mark, agent.settledAt),
        due: false,
        agent,
        failedAt: agent.settledAt,
      },
    ];
  });
}

/**
 * Every entry of the feed at `now`, in no order (`feedOrder` orders them):
 * the reader's own Inbox items, each Manager thread with the items keyed by
 * its messages folded into it, and the agents the reader started that
 * failed, as the module's head says, narrowed to one Manager where
 * `managerId` names one.
 */
export function inboxFeedEntries<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  sources: FeedSources<Holder, Item, Agent>,
): readonly FeedEntry<Holder, Item, Agent>[] {
  const { readerId, now, managerId } = sources;
  const narrowed = (agentId: string) => managerId === undefined || agentId === managerId;
  const threads = sources.threads.filter((thread) => narrowed(thread.agentId));
  const byMessage = threadsByMessage(threads);
  const asks = new Map<ManagerThreadView, FeedItem<Holder, Item>[]>();
  const items: FeedTaskThread<Holder, Item>[] = [];

  for (const { holder, items: held } of sources.groups) {
    for (const item of held) {
      if (!narrowed(item.agentId)) continue;

      const message = chatAskMessage(item);
      const thread = message === undefined ? undefined : byMessage.get(item.agentId)?.get(message);

      // Note that an ask folded into its thread is drawn there whoever it waits on, as the chat draws it.
      if (thread !== undefined) asks.set(thread, [...(asks.get(thread) ?? []), { holder, item }]);
      else if (readersItem(item, readerId)) items.push(itemEntry(holder, item, readerId, now));
    }
  }

  const managers = threads.map((thread) =>
    managerEntry(
      thread,
      (asks.get(thread) ?? []).toSorted((a, b) => a.item.postedAt - b.item.postedAt),
      readerId,
      now,
    ),
  );

  const failed = managerId === undefined ? feedFailedAgents(sources.agents, readerId) : [];

  return [...items, ...managers, ...failed];
}

/**
 * Where a thread's words on its card read their links, as the thread they
 * come from reads them: a task agent's Inbox thread under what holds it, its
 * workspace and repository, as the Inbox's own thread reads them; a
 * Manager's chat thread under the Manager's own, as its chat reads them,
 * whatever holds the asks folded into it. None while the Manager is not
 * listed, so its words read nothing rather than another workspace's.
 */
export function feedThreadPlace(
  entry: FeedTaskThread<InboxAnyHolder, InboxRow> | FeedManagerThread<InboxAnyHolder, InboxRow>,
  manager: FeedThreadPlace | undefined,
): FeedThreadPlace | undefined {
  if (entry.kind === FEED_ENTRY.MANAGER_THREAD) {
    return manager === undefined
      ? undefined
      : { workspaceId: manager.workspaceId, repository: manager.repository };
  }

  return {
    workspaceId: holderWorkspaceId(entry.holder),
    repository: holderRepository(entry.holder),
  };
}

/** Where the reader's reminder stands on one message of its thread: the message it was set on, whether its time has come, and when it is for. */
export interface MessageReminder {
  readonly messageId: string;
  /** Whether its time has come, which marks the message until the reminder is removed or set again, or, on a Manager's thread, the thread is read after it. */
  readonly due: boolean;
  /** When it is for, which the message's mark says once it came due; absent where an item that came back no longer carries its time (`inboxItemAtNow`). */
  readonly at?: number;
}

/**
 * The message of an Inbox item's thread the reader's reminder stands on, at
 * `now`; none where it stands on the item as a whole, or none stands. Note
 * that the service names the message only while the reminder stands, and
 * that an item whose reminder came due may no longer carry its time
 * (`inboxItemAtNow`), which reads as come due, at the time its feed entry
 * kept (`dueAt`) where given.
 */
export function itemMessageReminder(
  item: Pick<InboxFields, "remindAt" | "remindMessageId">,
  now: number,
  dueAt?: number | undefined,
): MessageReminder | undefined {
  const { remindAt, remindMessageId } = item;

  if (remindMessageId === undefined) return undefined;

  if (remindAt !== undefined) {
    return { messageId: remindMessageId, due: remindAt <= now, at: remindAt };
  }

  return dueAt === undefined
    ? { messageId: remindMessageId, due: true }
    : { messageId: remindMessageId, due: true, at: dueAt };
}

/** The message of a Manager's chat thread the reader's reminder stands on, at `now`; none where it stands on the thread as a whole, none stands, a change since it was set ended it, or it came due and the reader read the thread after, which settles it, as the feed weighs the thread's reminder (`threadReminder`). */
export function threadMessageReminder(
  thread: Pick<
    ManagerThreadView,
    "remindAt" | "remindThrough" | "remindMessageId" | "lastActivityAt" | "readThrough"
  >,
  now: number,
): MessageReminder | undefined {
  const { remindAt, remindThrough, remindMessageId, lastActivityAt, readThrough } = thread;
  const ended = remindThrough !== null && lastActivityAt > remindThrough;

  const settled =
    remindAt !== null && remindAt <= now && readThrough !== null && readThrough >= remindAt;

  if (
    remindAt === null ||
    ended ||
    settled ||
    remindMessageId === undefined ||
    remindMessageId === null
  ) {
    return undefined;
  }

  return { messageId: remindMessageId, due: remindAt <= now, at: remindAt };
}

/** The order a feed holds while its reader stays on it, by key: the entries, first to last, and those whose reminder had come due as they were placed. */
export interface FeedOrder {
  readonly keys: readonly string[];
  readonly due: readonly string[];
}

/** The entries in the order a feed holds, and the order to hold for its next delivery (`feedOrder`). */
export interface FeedOrdered<Entry> {
  readonly order: FeedOrder;
  readonly entries: readonly Entry[];
}

/** What the Inbox lists: what needs the reader, what is unread, or everything. */
export const FEED_LIST = {
  NEEDS_YOU: "needs-you",
  UNREAD: "unread",
  ALL: "all",
} as const;

export type FeedList = (typeof FEED_LIST)[keyof typeof FEED_LIST];

/** The entries a narrowed list shows, and the keys to hold for its next delivery (`feedListed`). */
export interface FeedListShown<Entry> {
  readonly held: readonly string[];
  readonly entries: readonly Entry[];
}

/** The entries newest activity first, the earlier listed first where two were active at once. */
function newestFirst<Entry extends FeedStanding>(entries: readonly Entry[]): readonly Entry[] {
  return entries.toSorted((a, b) => b.activityAt - a.activityAt);
}

/**
 * The entries in the order the feed holds, and the order to hold for the
 * next delivery. With none held, as the reader comes, it is the newest
 * activity first. Held, every entry keeps its place, however it moved since,
 * but for one whose reminder came due since it was placed, which stands
 * first, the newest of them first. An entry new to the feed is laid in by its
 * activity, before the first held entry less active than it, so a thread
 * posted since stands first while one a read landing late brings in stands
 * where its activity puts it. An entry gone from the feed leaves the order.
 */
export function feedOrder<Entry extends FeedStanding>(
  held: FeedOrder | undefined,
  entries: readonly Entry[],
): FeedOrdered<Entry> {
  const newest = newestFirst(entries);
  const due = newest.filter((entry) => entry.due).map((entry) => entry.key);

  if (held === undefined) {
    return { order: { keys: newest.map((entry) => entry.key), due }, entries: newest };
  }

  const placed = new Set(held.keys);
  const dueBefore = new Set(held.due);
  const cameDue = newest.filter((entry) => entry.due && !dueBefore.has(entry.key));
  const moved = new Set(cameDue.map((entry) => entry.key));
  const arrived = newest.filter((entry) => !placed.has(entry.key) && !moved.has(entry.key));
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));

  const laid = held.keys.flatMap((key) => {
    const entry = byKey.get(key);

    return entry === undefined || moved.has(key) ? [] : [entry];
  });

  // Note that each arrival is laid in the newest first, so arrivals keep their own order among themselves.
  for (const entry of arrived) {
    const before = laid.findIndex((each) => each.activityAt < entry.activityAt);
    laid.splice(before < 0 ? laid.length : before, 0, entry);
  }

  const ordered = [...cameDue, ...laid];

  return { order: { keys: ordered.map((entry) => entry.key), due }, entries: ordered };
}

/** How many of the entries are unread, as Unreads counts them. */
export function feedUnreadCount(entries: readonly FeedStanding[]): number {
  return entries.filter((entry) => entry.unread).length;
}

/** How many of the entries need the reader (the module's head), each once: the Inbox's count, which every card it counts is marked for. */
export function feedNeedsYouCount(entries: readonly FeedStanding[]): number {
  return entries.filter((entry) => entry.need !== undefined).length;
}

/** What an app's badge says of the feed, as Slack's badge does. */
export const FEED_BADGE = {
  /** How many entries need the reader (`feedNeedsYouCount`). */
  COUNT: "count",
  /** Nothing needs the reader, but something is unread. */
  DOT: "dot",
  /** Nothing needs the reader and nothing is unread: caught up. */
  NONE: "none",
} as const;

export type FeedBadge =
  | { readonly kind: typeof FEED_BADGE.COUNT; readonly count: number }
  | { readonly kind: typeof FEED_BADGE.DOT }
  | { readonly kind: typeof FEED_BADGE.NONE };

/** The badge the entries draw, and the instant it may next say otherwise with nothing else moving: the soonest reminder still ahead of them, as it comes due. */
export interface FeedBadgeAt {
  readonly badge: FeedBadge;
  readonly changesAt?: number;
}

/**
 * The badge the entries draw (`FEED_BADGE`): how many need the reader, the
 * Inbox's count, so the badge and the cards it counts are the same; else a
 * dot where any is unread, as Unreads lists them, but one the reader put off
 * with a reminder still ahead, which counts on no badge until it comes due;
 * else nothing. Each entry
 * was weighed at one instant, so the badge holds only until the soonest
 * reminder still ahead comes due (`changesAt`), when the entries are to be
 * weighed again.
 */
export function feedBadge(entries: readonly FeedStanding[]): FeedBadgeAt {
  const needing = feedNeedsYouCount(entries);
  const ahead = entries.flatMap((entry) => (entry.remindAt === undefined ? [] : [entry.remindAt]));

  const badge: FeedBadge =
    needing > 0
      ? { kind: FEED_BADGE.COUNT, count: needing }
      : entries.some((entry) => entry.unread && entry.remindAt === undefined)
        ? { kind: FEED_BADGE.DOT }
        : { kind: FEED_BADGE.NONE };

  return ahead.length === 0 ? { badge } : { badge, changesAt: Math.min(...ahead) };
}

/**
 * The entries a list shows, in the order given, and the keys to hold for the
 * next delivery: every entry the list takes (unread for Unread, needing the
 * reader for Needs you), and every entry it listed before (`held`), so an
 * entry read, answered, or resolved while the list stands keeps its place
 * until the reader changes the list, which holds nothing again. All lists
 * every entry and holds none.
 */
export function feedListed<Entry extends FeedStanding>(
  entries: readonly Entry[],
  list: FeedList,
  held: readonly string[],
): FeedListShown<Entry> {
  if (list === FEED_LIST.ALL) return { held: [], entries };

  const kept = new Set(held);

  const takes = (entry: Entry) =>
    list === FEED_LIST.UNREAD ? entry.unread : entry.need !== undefined;

  const listed = entries.filter((entry) => takes(entry) || kept.has(entry.key));

  return { held: listed.map((entry) => entry.key), entries: listed };
}

/** The entries Unreads lists (`feedListed`). */
export function feedUnreads<Entry extends FeedStanding>(
  entries: readonly Entry[],
  held: readonly string[],
): FeedListShown<Entry> {
  return feedListed(entries, FEED_LIST.UNREAD, held);
}

/** What reading an entry moves (`feedEntryRead`). */
export interface FeedEntryRead<Item extends InboxRow> {
  /** The read mark it moves to now: a Manager thread's, by its Manager and root, or a failed agent's; none for a task thread, which its item's own read reads. */
  readonly mark: { readonly agentId: string; readonly thread: string | undefined } | undefined;
  /** Its Inbox items: a task thread's own, or the asks folded into a Manager thread. */
  readonly items: readonly Item[];
  /** Those of them whose reminder came due, each with the instant it came due at, which the read lets go of, since an item keeps no mark it could be read past. */
  readonly dueItems: readonly FeedDueItem<Item>[];
}

/**
 * What reading `entry` moves, whether the reader viewed its card or opened
 * it (the module's head): its mark, which reads a Manager thread past its
 * own reminder come due, its items, and the items whose reminder came due,
 * to let go. A reminder still ahead stands, the mark leaving one set on a
 * Manager thread since, and nothing of it answers an ask.
 */
export function feedEntryRead<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
): FeedEntryRead<Item> {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return {
        mark: undefined,
        items: [entry.item],
        dueItems: entry.dueAt === undefined ? [] : [{ item: entry.item, dueAt: entry.dueAt }],
      };
    case FEED_ENTRY.MANAGER_THREAD: {
      const items = entry.asks.map(({ item }) => item);

      return {
        mark: { agentId: entry.thread.agentId, thread: entry.thread.rootId },
        items,
        dueItems: entry.dueAsks.flatMap(({ itemId, dueAt }) => {
          const item = items.find((each) => each.id === itemId);

          return item === undefined ? [] : [{ item, dueAt }];
        }),
      };
    }

    case FEED_ENTRY.AGENT_FAILED:
      return { mark: { agentId: entry.agent.id, thread: undefined }, items: [], dueItems: [] };
    default: {
      const unknown: never = entry;

      throw new Error(`A feed entry of no known kind: ${JSON.stringify(unknown)}`);
    }
  }
}
