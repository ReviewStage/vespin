import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "./agent-wire.js";
import {
  INBOX_PREVIEW_TAIL,
  type InboxFields,
  type InboxRow,
  threadNeedsReader,
} from "./inbox-digest.js";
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
import { countWords } from "./words.js";

export const FEED_ENTRY = {
  TASK_THREAD: "task-thread",
  MANAGER_THREAD: "manager-thread",
  AGENT_FAILED: "agent-failed",
} as const;

export type FeedEntryKind = (typeof FEED_ENTRY)[keyof typeof FEED_ENTRY];

export const FEED_NEED = {
  ASK: "ask",
  MENTION: "mention",
  REMINDER: "reminder",
} as const;

export type FeedNeed = (typeof FEED_NEED)[keyof typeof FEED_NEED];

export const FEED_NEED_WORDS = {
  [FEED_NEED.ASK]: "Asked you",
  [FEED_NEED.MENTION]: "Mentioned you",
  [FEED_NEED.REMINDER]: "Reminder",
} as const satisfies Record<FeedNeed, string>;

const THREAD_ASK = {
  NEEDS_YOU: "needs-you",
  WAITING_ON: "waiting-on",
  ANSWERED: "answered",
  RESOLVED: "resolved",
} as const;

type ThreadAskStanding =
  | { readonly kind: typeof THREAD_ASK.NEEDS_YOU }
  | { readonly kind: typeof THREAD_ASK.WAITING_ON; readonly waitsOn: InboxPerson }
  | { readonly kind: typeof THREAD_ASK.ANSWERED }
  | { readonly kind: typeof THREAD_ASK.RESOLVED };

const THREAD_ASK_WORDS = {
  ANSWERED: "Answered",
  RESOLVED: INBOX_SETTLED_STANDING.RESOLVED,
} as const;

export function waitingOnWords(name: string): string {
  return `Waiting on ${name}`;
}

export interface FeedReminderMark {
  readonly at?: number;
  readonly onRemove?: () => void;
}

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

export function earlierRepliesWords(count: number | undefined): string {
  if (count === undefined) return "Earlier replies";

  return countWords(count, { one: "earlier reply", many: "earlier replies" });
}

interface FeedStanding {
  readonly key: string;
  readonly activityAt: number;
  readonly unread: boolean;
  readonly remindAt?: number;
  readonly due: boolean;
  readonly dueAt?: number;
  readonly need?: FeedNeed;
}

export interface FeedItem<Holder, Item extends InboxRow> {
  readonly holder: Holder;
  readonly item: Item;
}

export interface FeedTaskThread<Holder, Item extends InboxRow>
  extends FeedStanding,
    FeedItem<Holder, Item> {
  readonly kind: typeof FEED_ENTRY.TASK_THREAD;
}

export interface FeedDueItem<Item> {
  readonly item: Item;
  readonly dueAt: number;
}

export interface FeedManagerThread<Holder, Item extends InboxRow> extends FeedStanding {
  readonly kind: typeof FEED_ENTRY.MANAGER_THREAD;
  readonly thread: ManagerThreadView;
  readonly asks: readonly FeedItem<Holder, Item>[];
  readonly dueAsks: readonly { readonly itemId: string; readonly dueAt: number }[];
}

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

export interface FeedAgentFailed<Agent extends FeedAgent = FeedAgent> extends FeedStanding {
  readonly kind: typeof FEED_ENTRY.AGENT_FAILED;
  readonly agent: Agent;
  readonly failedAt: number;
}

export interface FeedThreadPlace {
  readonly workspaceId: string;
  readonly repository: string | null;
}

export type FeedEntry<
  Holder = InboxAnyHolder,
  Item extends InboxRow = InboxRow,
  Agent extends FeedAgent = FeedAgent,
> = FeedTaskThread<Holder, Item> | FeedManagerThread<Holder, Item> | FeedAgentFailed<Agent>;

export interface FeedSources<Holder, Item extends InboxRow, Agent extends FeedAgent> {
  readonly groups: readonly { readonly holder: Holder; readonly items: readonly Item[] }[];
  readonly threads: readonly ManagerThreadView[];
  readonly agents: readonly Agent[];
  readonly readerId: string | undefined;
  readonly now: number;
  readonly managerId?: string | undefined;
}

interface ReminderStanding {
  readonly activityAt: number;
  readonly remindAt?: number;
  readonly due: boolean;
  readonly dueAt?: number;
}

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

export function threadReminderDue(thread: ManagerThreadView, now: number): boolean {
  return threadReminder(thread, now).due;
}

function itemReminder(item: InboxFields, now: number): ReminderStanding {
  const { updatedAt } = inboxItemAtNow(item, now);
  const { remindAt } = item;

  if (remindAt === undefined) return { activityAt: updatedAt, due: false };

  return remindAt > now
    ? { activityAt: updatedAt, remindAt, due: false }
    : { activityAt: updatedAt, due: true, dueAt: remindAt };
}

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

function mentionsReader(text: string, readerId: string): boolean {
  return mentionsIn(text, null).some(
    ({ mention }) => mention.kind === MENTION_KIND.PERSON && mention.userId === readerId,
  );
}

function askWaitsOnReader(item: InboxRow, readerId: string | undefined, now: number): boolean {
  const putOff = item.remindAt !== undefined && item.remindAt > now;

  return threadNeedsReader(item, readerId) && !putOff;
}

function threadAskStanding(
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

interface FeedNeeds {
  readonly ask: boolean;
  readonly mention: boolean;
  readonly due: boolean;
}

function needFields(needs: FeedNeeds): Pick<FeedStanding, "need"> {
  if (needs.ask) return { need: FEED_NEED.ASK };

  if (needs.mention) return { need: FEED_NEED.MENTION };

  return needs.due ? { need: FEED_NEED.REMINDER } : {};
}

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

function managerThreadNeeds(
  thread: ManagerThreadView | undefined,
  asks: readonly InboxRow[],
  readerId: string | undefined,
  now: number,
): FeedNeeds {
  if (thread !== undefined && threadReminder(thread, now).remindAt !== undefined) {
    return { ask: false, mention: false, due: false };
  }

  const ask = threadAskStanding(asks, readerId, now)?.kind === THREAD_ASK.NEEDS_YOU;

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

function managerThreadNeed(
  thread: ManagerThreadView | undefined,
  asks: readonly InboxRow[],
  readerId: string | undefined,
  now: number,
): FeedNeed | undefined {
  return needFields(managerThreadNeeds(thread, asks, readerId, now)).need;
}

export interface ThreadReason {
  readonly words: string;
  readonly needsReader: boolean;
}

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

  const ahead = [reminder, ...asked].flatMap((each) =>
    each.remindAt === undefined ? [] : [each.remindAt],
  );

  const remindAt = ahead.length === 0 ? undefined : Math.min(...ahead);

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
      mention:
        readerId !== undefined && reminder.remindAt === undefined && itemMentions(item, readerId),
      due: reminder.due,
    }),
    holder,
    item: inboxItemAtNow(item, now),
  };
}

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

export interface MessageReminder {
  readonly messageId: string;
  readonly due: boolean;
  readonly at?: number;
}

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

export interface FeedOrder {
  readonly keys: readonly string[];
  readonly due: readonly string[];
}

export interface FeedOrdered<Entry> {
  readonly order: FeedOrder;
  readonly entries: readonly Entry[];
}

export const FEED_LIST = {
  NEEDS_YOU: "needs-you",
  UNREAD: "unread",
  ALL: "all",
} as const;

export type FeedList = (typeof FEED_LIST)[keyof typeof FEED_LIST];

export interface FeedListShown<Entry> {
  readonly held: readonly string[];
  readonly entries: readonly Entry[];
}

function newestFirst<Entry extends FeedStanding>(entries: readonly Entry[]): readonly Entry[] {
  return entries.toSorted((a, b) => b.activityAt - a.activityAt);
}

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

  for (const entry of arrived) {
    const before = laid.findIndex((each) => each.activityAt < entry.activityAt);
    laid.splice(before < 0 ? laid.length : before, 0, entry);
  }

  const ordered = [...cameDue, ...laid];

  return { order: { keys: keptPlaces(ordered, held.keys, moved), due }, entries: ordered };
}

/**
 * The keys of `ordered` with each of `held` that it no longer holds kept at
 * its place, after the held key before it, so a thread whose read is on its
 * way again lands back where it stood rather than as one newly arrived.
 */
function keptPlaces(
  ordered: readonly FeedStanding[],
  held: readonly string[],
  moved: ReadonlySet<string>,
): readonly string[] {
  const keys = ordered.map((entry) => entry.key);
  const present = new Set(keys);
  const first = keys.length - ordered.filter((entry) => !moved.has(entry.key)).length;
  let after: string | undefined;

  for (const key of held) {
    if (moved.has(key)) continue;

    if (!present.has(key)) {
      keys.splice(after === undefined ? first : keys.indexOf(after) + 1, 0, key);
      present.add(key);
    }

    after = key;
  }

  return keys;
}

export const FEED_VIEW = {
  INBOX: "inbox",
  ALL: "all",
} as const;

export type FeedView = (typeof FEED_VIEW)[keyof typeof FEED_VIEW];

export const FEED_SECTION = {
  NEEDS_YOU: "needs-you",
  NEW: "new",
} as const;

type FeedSection = (typeof FEED_SECTION)[keyof typeof FEED_SECTION];

/**
 * What the feed holds of its cards as it first laid them, until the reader
 * brings it up to date: the Inbox section each card stood in, and when each
 * card's thread last moved as it was laid.
 */
export interface FeedLaid {
  readonly sections: ReadonlyMap<string, FeedSection>;
  readonly activity: ReadonlyMap<string, number>;
  /** The threads the reader marked read all at once whose read is still on its way, which the Inbox leaves out until it lands or something new does. */
  readonly marked: ReadonlySet<string>;
}

export const FEED_NOTHING_LAID: FeedLaid = {
  sections: new Map(),
  activity: new Map(),
  marked: new Set(),
};

/** The feed as the reader sees it now (`feedLay`). */
export interface FeedLaidOut<Entry> {
  readonly laid: FeedLaid;
  /** The Inbox's Needs you section, in the feed's order. */
  readonly needsYou: readonly Entry[];
  /** The Inbox's New section, in the feed's order. */
  readonly fresh: readonly Entry[];
  /** The keys the Inbox still holds only because it laid them so: read or answered since, which the reader sees faded. */
  readonly kept: ReadonlySet<string>;
  /** How many cards bringing the list up to date would move: those the Inbox keeps, and those whose thread moved since it was laid. */
  readonly updates: number;
}

function sectionNow(entry: FeedStanding): FeedSection | undefined {
  if (entry.need !== undefined) return FEED_SECTION.NEEDS_YOU;

  return entry.unread ? FEED_SECTION.NEW : undefined;
}

/**
 * Lays the feed's `entries`, in its order, into the Inbox's two sections as
 * `laid` holds them. A card that comes to need the reader stands in Needs you
 * at once, so an ask is never left below; a card read or answered stays where
 * it was laid, kept, until the reader brings the list up to date and lays it
 * afresh from `FEED_NOTHING_LAID`. A card `focus` names stands in New where it
 * stands nowhere else, while the link asks for it, so a link to it always
 * lands. `view` says which list
 * the reader stands in, the Inbox or All, since only the Inbox keeps cards.
 */
export function feedLay<Entry extends FeedStanding>(
  entries: readonly Entry[],
  laid: FeedLaid,
  view: FeedView,
  focus?: string | undefined,
): FeedLaidOut<Entry> {
  const sections = new Map<string, FeedSection>();
  const activity = new Map(laid.activity);
  const marked = new Set<string>();
  const needsYou: Entry[] = [];
  const fresh: Entry[] = [];
  const kept = new Set<string>();
  let moved = 0;

  for (const entry of entries) {
    const now = sectionNow(entry);
    const known = activity.get(entry.key);
    const at = known ?? entry.activityAt;
    activity.set(entry.key, at);
    const held = laid.sections.get(entry.key);
    // Note that a thread marked read with the rest stays out while its read is on its way, and is let go once the read lands or something new does, so a thread the reader marks unread later comes in.
    const waiting = laid.marked.has(entry.key) && entry.unread && entry.activityAt <= at;

    if (waiting) marked.add(entry.key);
    const section = waiting ? undefined : now === FEED_SECTION.NEEDS_YOU ? now : (held ?? now);

    if (view === FEED_VIEW.ALL && entry.activityAt > at) moved += 1;

    // Note that a card a link asks for stands in New while it is asked for, laid nowhere and counted as no update, so it leaves as the link does.
    if (section === undefined) {
      if (entry.key === focus) fresh.push(entry);
      continue;
    }

    sections.set(entry.key, section);
    (section === FEED_SECTION.NEEDS_YOU ? needsYou : fresh).push(entry);

    if (section !== now) kept.add(entry.key);
    else if (view === FEED_VIEW.INBOX && entry.activityAt > at) moved += 1;
  }

  const updates = moved + (view === FEED_VIEW.INBOX ? kept.size : 0);

  return { laid: { sections, activity, marked }, needsYou, fresh, kept, updates };
}

/**
 * The feed laid as the reader has read every thread of `entries`: the Inbox
 * holds only those that ask them something, since reading clears a mention
 * and a reminder come due, and the rest stay out while their reads are on
 * their way.
 */
export function feedLaidRead(entries: readonly FeedStanding[]): FeedLaid {
  return {
    sections: new Map(
      entries.flatMap((entry) =>
        entry.need === FEED_NEED.ASK ? [[entry.key, FEED_SECTION.NEEDS_YOU] as const] : [],
      ),
    ),
    activity: new Map(entries.map((entry) => [entry.key, entry.activityAt] as const)),
    marked: new Set(
      entries.flatMap((entry) => (entry.need !== FEED_NEED.ASK && entry.unread ? [entry.key] : [])),
    ),
  };
}

/** The replies that landed on a card since the feed laid it: how many, and the first of them, which New stands over. */
export interface FeedFresh {
  readonly count: number;
  /** Whether more may have landed than `count`, the preview read holding only the latest replies and every one of them new. */
  readonly more: boolean;
  readonly first: { readonly id: string; readonly at: number };
}

interface FreshMessage {
  readonly id: string;
  readonly at: number;
  readonly own: boolean;
}

/** The latest messages of a thread the feed reads, and whether the thread holds more than those. */
interface FreshRead {
  readonly messages: readonly FreshMessage[];
  readonly cut: boolean;
}

function freshMessages<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
  readerId: string | undefined,
): FreshRead {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD: {
      const { tail } = entry.item.digest;

      return {
        messages: tail.map((message) => ({
          id: message.id,
          at: message.createdAt,
          own:
            message.author === INBOX_MESSAGE_AUTHOR.MEMBER && message.member?.userId === readerId,
        })),
        cut: tail.length >= INBOX_PREVIEW_TAIL,
      };
    }

    case FEED_ENTRY.MANAGER_THREAD:
      return {
        messages: entry.thread.replies.map((reply) => ({
          id: reply.id,
          at: reply.createdAt,
          own: reply.authorUserId === readerId,
        })),
        cut: entry.thread.replyCount > entry.thread.replies.length,
      };
    default:
      return { messages: [], cut: false };
  }
}

/**
 * The replies someone else sent on `entry` since `laid` holds it was laid:
 * none where it was not laid, as a thread that arrived since is new as a
 * whole, or where none came. A thread is read from its preview, so where
 * every message it holds came since, the count is the least that landed
 * (`more`), and New stands over the first of them the preview holds.
 */
export function feedFresh<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
  laid: FeedLaid,
  readerId: string | undefined,
): FeedFresh | undefined {
  const since = laid.activity.get(entry.key);

  if (since === undefined || entry.activityAt <= since) return undefined;
  const { messages, cut } = freshMessages(entry, readerId);
  const landed = messages.filter((each) => each.at > since && !each.own);
  // Note that where every message the preview holds came since, more may have come before them, so the count is the least that landed.
  const more = cut && messages.every((each) => each.at > since);

  const first = landed.reduce<FreshMessage | undefined>(
    (earliest, each) => (earliest === undefined || each.at < earliest.at ? each : earliest),
    undefined,
  );

  return first === undefined
    ? undefined
    : { count: landed.length, more, first: { id: first.id, at: first.at } };
}

/** How many threads the Inbox's tab counts: those that need the reader or are unread. */
export function feedInboxCount(entries: readonly FeedStanding[]): number {
  return entries.filter((entry) => sectionNow(entry) !== undefined).length;
}

export function feedUnreadCount(entries: readonly FeedStanding[]): number {
  return entries.filter((entry) => entry.unread).length;
}

export function feedNeedsYouCount(entries: readonly FeedStanding[]): number {
  return entries.filter((entry) => entry.need !== undefined).length;
}

export const FEED_BADGE = {
  COUNT: "count",
  DOT: "dot",
  NONE: "none",
} as const;

export type FeedBadge =
  | { readonly kind: typeof FEED_BADGE.COUNT; readonly count: number }
  | { readonly kind: typeof FEED_BADGE.DOT }
  | { readonly kind: typeof FEED_BADGE.NONE };

export interface FeedBadgeAt {
  readonly badge: FeedBadge;
  readonly changesAt?: number;
}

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

export interface FeedEntryRead<Item extends InboxRow> {
  readonly mark: { readonly agentId: string; readonly thread: string | undefined } | undefined;
  readonly items: readonly Item[];
  readonly dueItems: readonly FeedDueItem<Item>[];
}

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
