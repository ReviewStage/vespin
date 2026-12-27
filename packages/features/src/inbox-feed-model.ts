import type { UsageLimitAgent } from "@repo/wire/ui-messages";
import { noticeHarnessOf, usageLimitAgentOf } from "./agent-runtime-models.js";
import {
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_STATUS,
  agentWorksForPerson,
  type ListedAgent,
} from "./agent-wire.js";
import { RESOLVE } from "./inbox-ask-words.js";
import {
  INBOX_PREVIEW_TAIL,
  type InboxFields,
  type InboxRow,
  threadNeedsReader,
} from "./inbox-digest.js";
import {
  INBOX_SETTLED_STANDING,
  type InboxAnyHolder,
  inboxItemAtNow,
  inboxItemPutOff,
  inboxSettledStanding,
  isUnread,
  readersItem,
} from "./inbox-list-model.js";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxMessage,
  type InboxPerson,
  inboxStartTitle,
  inboxStartTitlePieces,
  inboxWaitsOn,
  type StartTitlePiece,
} from "./inbox-wire.js";
import { chatAskMessage } from "./manager-chat-ask.js";
import { MANAGER_CHAT_INTENT, type ManagerChatIntent } from "./manager-chat-live.js";
import {
  type ManagerThreadMessage,
  type ManagerThreadView,
  threadPinned,
} from "./manager-threads-live.js";
import { MENTION_KIND, mentionsIn } from "./mention-link.js";
import { type NewLineMessage, wroteThroughOf } from "./new-line-model.js";
import type { PlainLinkNames } from "./place-chip-model.js";
import { storedTitle } from "./plain-words.js";
import { readsUnread } from "./read-mark.js";
import { TASK_STATUS, type TaskStatus } from "./task-wire.js";
import { countWords } from "./words.js";

export const FEED_ENTRY = {
  TASK_THREAD: "task-thread",
  MANAGER_THREAD: "manager-thread",
  AGENT_FAILED: "agent-failed",
} as const;

export const FEED_NEED = {
  ASK: "ask",
  MENTION: "mention",
  REMINDER: "reminder",
} as const;

export type FeedNeed = (typeof FEED_NEED)[keyof typeof FEED_NEED];

export const FEED_NEED_WORDS = {
  [FEED_NEED.ASK]: "Needs you",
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

export function inboxLineMessage(
  message: Pick<InboxMessage, "id" | "createdAt" | "author" | "member">,
  readerId: string | undefined,
): NewLineMessage {
  const own = message.author === INBOX_MESSAGE_AUTHOR.MEMBER && message.member?.userId === readerId;

  return { id: message.id, at: message.createdAt, own };
}

export function moreRepliesWords(count: number): string {
  return countWords(count, { one: "more reply", many: "more replies" });
}

export function earlierMessagesWords(count: number): string {
  return countWords(count, { one: "earlier message", many: "earlier messages" });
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

interface FeedItem<Holder, Item extends InboxRow> {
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
  | "worksFor"
  | "settledAt"
  | "archivedAt"
  | "readThrough"
  | "markedUnread"
>;

export interface FeedLimitReached<Agent> {
  readonly limit: UsageLimitAgent;
  readonly agents: readonly Agent[];
}

export interface FeedAgentFailed<Agent extends FeedAgent = FeedAgent> extends FeedStanding {
  readonly kind: typeof FEED_ENTRY.AGENT_FAILED;
  readonly agent: Agent;
  readonly failedAt: number;
  readonly limitReached?: FeedLimitReached<Agent> | undefined;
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
  readonly quietPinned?: boolean;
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

export function mentionsReader(text: string, readerId: string): boolean {
  return mentionsIn(text, null).some(
    ({ mention }) => mention.kind === MENTION_KIND.PERSON && mention.userId === readerId,
  );
}

function askWaitsOnReader(item: InboxRow, readerId: string | undefined, now: number): boolean {
  return threadNeedsReader(item, readerId) && !inboxItemPutOff(item, now);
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

const THREAD_LANE = {
  CALL: "call",
  LOOK: "look",
  QUIET: "quiet",
} as const;

type ThreadLane = (typeof THREAD_LANE)[keyof typeof THREAD_LANE];

const LOOK_INTENTS: ReadonlySet<ManagerChatIntent> = new Set([
  MANAGER_CHAT_INTENT.ANSWER,
  MANAGER_CHAT_INTENT.RESULT,
  MANAGER_CHAT_INTENT.ALERT,
]);

function threadMessagesOf(thread: ManagerThreadView): readonly ManagerThreadMessage[] {
  return [thread.root, ...thread.askedEarlier, ...thread.replies];
}

function allRepliesHeld(thread: ManagerThreadView): boolean {
  return thread.askedEarlier.length + thread.replies.length >= thread.replyCount;
}

function unreadRepliesHeld(thread: ManagerThreadView): boolean {
  const oldestShown = thread.replies[0];

  return (
    allRepliesHeld(thread) ||
    (thread.readThrough !== null &&
      oldestShown !== undefined &&
      oldestShown.createdAt <= thread.readThrough)
  );
}

function fromOthers(message: ManagerThreadMessage, readerId: string | undefined): boolean {
  return readerId === undefined || message.authorUserId !== readerId;
}

function quietMessage(message: ManagerThreadMessage): boolean {
  return message.intent === MANAGER_CHAT_INTENT.QUIET;
}

function lookMessage(message: ManagerThreadMessage): boolean {
  const { intent } = message;

  return intent !== undefined && intent !== null && LOOK_INTENTS.has(intent);
}

function closedByAgent(item: InboxRow): boolean {
  return (
    item.status === INBOX_STATUS.CLOSED &&
    item.closedBy === undefined &&
    item.closedReason !== undefined
  );
}

function settledAskMessages(asks: readonly InboxRow[]): ReadonlySet<string> {
  return new Set(
    asks.flatMap((item) => {
      const settled = item.status === INBOX_STATUS.ANSWERED || closedByAgent(item);
      const message = settled ? chatAskMessage(item) : undefined;

      return message === undefined ? [] : [message];
    }),
  );
}

function managerThreadLane(
  thread: ManagerThreadView,
  readerId: string | undefined,
  asks: readonly InboxRow[],
): ThreadLane | undefined {
  const { readThrough } = thread;
  const settled = settledAskMessages(asks);

  const unread = [...thread.askedEarlier, ...thread.replies].filter(
    (message) =>
      fromOthers(message, readerId) &&
      !settled.has(message.id) &&
      (readThrough === null || message.createdAt > readThrough),
  );

  if (unread.some((message) => message.intent === MANAGER_CHAT_INTENT.ASK)) {
    return THREAD_LANE.CALL;
  }

  if (
    unread.length === 0 ||
    !unreadRepliesHeld(thread) ||
    unread.some((message) => (message.intent ?? null) === null)
  ) {
    return undefined;
  }

  return unread.some(lookMessage) ? THREAD_LANE.LOOK : THREAD_LANE.QUIET;
}

function quietThread(thread: ManagerThreadView, readerId: string | undefined): boolean {
  const theirs = threadMessagesOf(thread).filter((message) => fromOthers(message, readerId));

  return (
    !thread.markedUnread &&
    thread.remindAt === null &&
    allRepliesHeld(thread) &&
    theirs.length > 0 &&
    theirs.every(quietMessage)
  );
}

function managerThreadNeeds(
  thread: ManagerThreadView | undefined,
  asks: readonly InboxRow[],
  readerId: string | undefined,
  now: number,
): FeedNeeds {
  const none = { ask: false, mention: false, due: false };

  if (thread !== undefined && threadReminder(thread, now).remindAt !== undefined) return none;

  const lane = thread === undefined ? undefined : managerThreadLane(thread, readerId, asks);
  const asked = threadAskStanding(asks, readerId, now)?.kind === THREAD_ASK.NEEDS_YOU;

  if (!asked && thread?.setAside === true) return none;

  const ask = asked || lane === THREAD_LANE.CALL;

  const mention =
    thread !== undefined &&
    readerId !== undefined &&
    lane === undefined &&
    (thread.mentionsUnread ??
      [thread.root, ...thread.replies].some((message) =>
        threadMessageMentions(message, thread.readThrough, readerId),
      ));

  const due =
    (thread !== undefined && threadReminder(thread, now).due) ||
    asks.some((item) => item.setAside !== true && itemReminder(item, now).due);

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
    case THREAD_ASK.RESOLVED:
      return { words: THREAD_ASK_WORDS.RESOLVED, needsReader: false };
    default:
      return undefined;
  }
}

export const FEED_HANDLING = {
  NEEDS_YOU: "needs-you",
  WAITING: "waiting",
  OPEN: "open",
  HANDLED: "handled",
  WITHDRAWN: "withdrawn",
} as const;

type FeedHandling = (typeof FEED_HANDLING)[keyof typeof FEED_HANDLING];

const FEED_HANDLING_STATUS = {
  [FEED_HANDLING.NEEDS_YOU]: TASK_STATUS.TODO,
  [FEED_HANDLING.WAITING]: TASK_STATUS.IN_PROGRESS,
  [FEED_HANDLING.OPEN]: TASK_STATUS.TODO,
  [FEED_HANDLING.HANDLED]: TASK_STATUS.DONE,
  [FEED_HANDLING.WITHDRAWN]: TASK_STATUS.CANCELED,
} as const satisfies Record<FeedHandling, TaskStatus>;

const FEED_DONE = "Done";

export type FeedHandlingStanding =
  | {
      readonly handling: typeof FEED_HANDLING.NEEDS_YOU | typeof FEED_HANDLING.WAITING;
    }
  | { readonly handling: typeof FEED_HANDLING.OPEN; readonly asked: boolean }
  | {
      readonly handling: typeof FEED_HANDLING.HANDLED | typeof FEED_HANDLING.WITHDRAWN;
      readonly settled: string;
    };

function itemsHandling(
  items: readonly InboxRow[],
  readerId: string | undefined,
  now: number,
): FeedHandlingStanding {
  const standing = threadAskStanding(items, readerId, now);

  if (standing?.kind === THREAD_ASK.NEEDS_YOU) return { handling: FEED_HANDLING.NEEDS_YOU };

  if (standing?.kind === THREAD_ASK.WAITING_ON) return { handling: FEED_HANDLING.WAITING };

  const asked = items.some((item) => item.digest.asked);

  if (items.some((item) => item.status === INBOX_STATUS.OPEN)) {
    return { handling: FEED_HANDLING.OPEN, asked };
  }

  const outcomes = items.map(inboxSettledStanding);

  const kept =
    outcomes.find(
      (settled) =>
        settled !== INBOX_SETTLED_STANDING.RESOLVED && settled !== INBOX_SETTLED_STANDING.WITHDRAWN,
    ) ?? outcomes.find((settled) => settled === INBOX_SETTLED_STANDING.RESOLVED);

  if (kept === undefined) {
    return { handling: FEED_HANDLING.WITHDRAWN, settled: INBOX_SETTLED_STANDING.WITHDRAWN };
  }

  return {
    handling: FEED_HANDLING.HANDLED,
    settled: !asked && kept === INBOX_SETTLED_STANDING.RESOLVED ? FEED_DONE : kept,
  };
}

function threadDoneHandling(thread: ManagerThreadView): FeedHandlingStanding {
  const { doneThrough, lastActivityAt } = thread;

  return doneThrough === undefined || doneThrough === null || doneThrough < lastActivityAt
    ? { handling: FEED_HANDLING.OPEN, asked: false }
    : { handling: FEED_HANDLING.HANDLED, settled: FEED_DONE };
}

export function feedEntryHandling<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
  readerId: string | undefined,
  now: number,
): FeedHandlingStanding | undefined {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return itemsHandling([entry.item], readerId, now);
    case FEED_ENTRY.MANAGER_THREAD:
      return entry.asks.length === 0
        ? threadDoneHandling(entry.thread)
        : itemsHandling(
            entry.asks.map(({ item }) => item),
            readerId,
            now,
          );
    case FEED_ENTRY.AGENT_FAILED:
      return undefined;
  }
}

export const FEED_SETTLE = {
  RESOLVE: "resolve",
  MARK_DONE: "mark-done",
} as const;

export type FeedSettle<Item> =
  | {
      readonly kind: typeof FEED_SETTLE.RESOLVE;
      readonly items: readonly Item[];
      readonly words: string | undefined;
    }
  | { readonly kind: typeof FEED_SETTLE.MARK_DONE };

export interface FeedCardMark<Item> {
  readonly status: TaskStatus;
  readonly label: string;
  readonly settled?: string | undefined;
  readonly reason?: string | undefined;
  readonly settle?: FeedSettle<Item> | undefined;
}

function askedItems<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
): readonly Item[] {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return [entry.item];
    case FEED_ENTRY.MANAGER_THREAD:
      return entry.asks.map(({ item }) => item);
    case FEED_ENTRY.AGENT_FAILED:
      return [];
  }
}

function entrySettle<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
  unasked: boolean,
): FeedSettle<Item> | undefined {
  if (entry.kind === FEED_ENTRY.MANAGER_THREAD && entry.asks.length === 0) {
    return { kind: FEED_SETTLE.MARK_DONE };
  }

  const items = askedItems(entry).filter((item) => item.status === INBOX_STATUS.OPEN);

  return items.length === 0
    ? undefined
    : {
        kind: FEED_SETTLE.RESOLVE,
        items,
        words: unasked ? INBOX_FEED_WORDS.MARKED_DONE : undefined,
      };
}

function settledMark(status: TaskStatus, settled: string): FeedCardMark<never> {
  return {
    status,
    label: settled,
    settled,
    reason: settled === INBOX_SETTLED_STANDING.ANSWERED ? undefined : settled,
  };
}

export function feedEntryMark<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
  readerId: string | undefined,
  now: number,
): FeedCardMark<Item> | undefined {
  const handling = feedEntryHandling(entry, readerId, now);

  if (handling === undefined) return undefined;
  const status = FEED_HANDLING_STATUS[handling.handling];

  if ("settled" in handling) return settledMark(status, handling.settled);
  const unasked = handling.handling === FEED_HANDLING.OPEN && !handling.asked;

  return {
    status,
    label: unasked ? INBOX_FEED_WORDS.MARK_DONE : RESOLVE,
    settle: entrySettle(entry, unasked),
  };
}

function shownStoredTitle(title: string, links: PlainLinkNames | undefined): string | undefined {
  const said = storedTitle(title, links);

  return said === "" ? undefined : said;
}

export function feedEntryStoredTitle<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
): string | undefined {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return entry.item.title;
    case FEED_ENTRY.MANAGER_THREAD:
      return (
        entry.asks.findLast(({ item }) => item.status === INBOX_STATUS.OPEN) ?? entry.asks.at(-1)
      )?.item.title;
    case FEED_ENTRY.AGENT_FAILED:
      return undefined;
  }
}

export function feedEntryTitle<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
  links?: PlainLinkNames,
): string | undefined {
  const stored = feedEntryStoredTitle(entry);

  if (stored !== undefined) return shownStoredTitle(stored, links);

  return entry.kind === FEED_ENTRY.MANAGER_THREAD
    ? inboxStartTitle({ text: entry.thread.root.text, attachments: entry.thread.root.attachments })
    : undefined;
}

export function feedEntryStartTitle<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
): readonly StartTitlePiece[] | undefined {
  if (entry.kind !== FEED_ENTRY.MANAGER_THREAD || feedEntryStoredTitle(entry) !== undefined) {
    return undefined;
  }

  return inboxStartTitlePieces(entry.thread.root);
}

export function feedEntryHandled<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
  readerId: string | undefined,
  now: number,
): boolean {
  const handling = feedEntryHandling(entry, readerId, now)?.handling;

  return handling === FEED_HANDLING.HANDLED || handling === FEED_HANDLING.WITHDRAWN;
}

function wroteLast(writes: readonly NewLineMessage[]): boolean {
  const newest = (own: boolean) =>
    Math.max(-Infinity, ...writes.flatMap((each) => (each.own === own ? [each.at] : [])));

  const wrote = newest(true);

  return wrote > -Infinity && wrote > newest(false);
}

function readerWroteLast(
  thread: ManagerThreadView,
  asks: readonly InboxRow[],
  readerId: string | undefined,
): boolean {
  if (readerId === undefined) return false;

  const chat = [thread.root, ...thread.askedEarlier, ...thread.replies].map((message) => ({
    id: message.id,
    at: message.createdAt,
    own: message.authorUserId === readerId,
  }));

  const said = asks.flatMap((item) =>
    item.digest.tail.map((message) => inboxLineMessage(message, readerId)),
  );

  return wroteLast([...chat, ...said]);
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

  const quiet =
    managerThreadLane(
      thread,
      readerId,
      asks.map(({ item }) => item),
    ) === THREAD_LANE.QUIET;

  return {
    kind: FEED_ENTRY.MANAGER_THREAD,
    key: String(thread.rootSeq),
    activityAt,
    unread:
      (thread.unread &&
        (thread.markedUnread ||
          (!quiet &&
            !readerWroteLast(
              thread,
              asks.map(({ item }) => item),
              readerId,
            )))) ||
      reminder.due ||
      asks.some(({ item }) => isUnread(item)),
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
    unread: isUnread(item),
    ...reminderFields(reminder),
    ...needFields({
      ask: askWaitsOnReader(item, readerId, now),
      mention:
        readerId !== undefined && !inboxItemPutOff(item, now) && itemMentions(item, readerId),
      due: reminder.due && item.setAside !== true,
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
    agentWorksForPerson(agent, readerId) &&
    agent.archivedAt === undefined &&
    agent.settledAt !== undefined
  );
}

function feedFailedAgents<Agent extends FeedAgent>(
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

type ThreadSources<Holder, Item extends InboxRow> = Omit<
  FeedSources<Holder, Item, FeedAgent>,
  "agents"
>;

interface ThreadEntries<Holder, Item extends InboxRow> {
  readonly items: readonly FeedTaskThread<Holder, Item>[];
  readonly managers: readonly FeedManagerThread<Holder, Item>[];
}

function threadEntries<Holder, Item extends InboxRow>(
  sources: ThreadSources<Holder, Item>,
): ThreadEntries<Holder, Item> {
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

  return { items, managers };
}

export function pinnedFeedEntries<Holder, Item extends InboxRow>(
  sources: ThreadSources<Holder, Item> & { readonly managerId: string },
): readonly FeedManagerThread<Holder, Item>[] {
  return threadEntries(sources).managers;
}

export function inboxFeedEntries<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  sources: FeedSources<Holder, Item, Agent>,
): readonly FeedEntry<Holder, Item, Agent>[] {
  const { readerId, managerId } = sources;
  const { items, managers: every } = threadEntries(sources);

  const managers = every.filter(
    ({ asks, thread }) =>
      asks.length > 0 ||
      !quietThread(thread, readerId) ||
      (sources.quietPinned === true && threadPinned(thread)),
  );

  const failed = managerId === undefined ? feedFailedAgents(sources.agents, readerId) : [];

  return [...items, ...managers, ...failed];
}

export function agentFeedEntries<Entry extends FeedEntry<unknown, InboxRow, FeedAgent>>(
  entries: readonly Entry[],
  agentId: string,
): readonly Entry[] {
  return entries.filter((entry) => feedEntryAgent(entry) === agentId);
}

function feedEntryAgent(entry: FeedEntry<unknown, InboxRow, FeedAgent>): string {
  switch (entry.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return entry.item.agentId;
    case FEED_ENTRY.MANAGER_THREAD:
      return entry.thread.agentId;
    case FEED_ENTRY.AGENT_FAILED:
      return entry.agent.id;
  }
}

function sameRow<Item extends InboxRow>(a: Item, b: Item): boolean {
  if (a === b) return true;
  const theirs = new Map(Object.entries(b));
  const ours = Object.entries(a);

  return (
    ours.length === theirs.size &&
    ours.every(([field, value]) => theirs.has(field) && Object.is(value, theirs.get(field)))
  );
}

function sameStanding(a: FeedStanding, b: FeedStanding): boolean {
  return (
    a.key === b.key &&
    a.activityAt === b.activityAt &&
    a.unread === b.unread &&
    a.remindAt === b.remindAt &&
    a.due === b.due &&
    a.dueAt === b.dueAt &&
    a.need === b.need
  );
}

function sameAsks<Holder, Item extends InboxRow>(
  a: readonly FeedItem<Holder, Item>[],
  b: readonly FeedItem<Holder, Item>[],
): boolean {
  return (
    a.length === b.length &&
    a.every((ask, at) => {
      const other = b[at];

      return other !== undefined && ask.holder === other.holder && sameRow(ask.item, other.item);
    })
  );
}

type FeedDueAsks = FeedManagerThread<InboxAnyHolder, InboxRow>["dueAsks"];

function sameDueAsks(a: FeedDueAsks, b: FeedDueAsks): boolean {
  return (
    a.length === b.length &&
    a.every((due, at) => due.itemId === b[at]?.itemId && due.dueAt === b[at]?.dueAt)
  );
}

function sameEntry<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  a: FeedEntry<Holder, Item, Agent>,
  b: FeedEntry<Holder, Item, Agent>,
): boolean {
  if (!sameStanding(a, b)) return false;

  switch (a.kind) {
    case FEED_ENTRY.TASK_THREAD:
      return b.kind === a.kind && a.holder === b.holder && sameRow(a.item, b.item);
    case FEED_ENTRY.MANAGER_THREAD:
      return (
        b.kind === a.kind &&
        a.thread === b.thread &&
        sameAsks(a.asks, b.asks) &&
        sameDueAsks(a.dueAsks, b.dueAsks)
      );
    case FEED_ENTRY.AGENT_FAILED:
      return (
        b.kind === a.kind &&
        a.agent === b.agent &&
        a.failedAt === b.failedAt &&
        a.limitReached === b.limitReached
      );
  }
}

export function feedEntriesKept<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  was: readonly FeedEntry<Holder, Item, Agent>[],
  entries: readonly FeedEntry<Holder, Item, Agent>[],
): readonly FeedEntry<Holder, Item, Agent>[] {
  if (was === entries) return entries;
  const held = new Map(was.map((entry) => [entry.key, entry]));

  const kept = entries.map((entry) => {
    const before = held.get(entry.key);

    return before !== undefined && sameEntry(before, entry) ? before : entry;
  });

  return kept.length === was.length && kept.every((entry, at) => entry === was[at]) ? was : kept;
}

type LimitedAgent = FeedAgent & Pick<ListedAgent, "model" | "runtime" | "turn">;

function limitOf(agent: LimitedAgent): UsageLimitAgent | undefined {
  if (agent.turn?.failure !== AGENT_FAILURE.PLAN_LIMIT) return undefined;
  const harness = noticeHarnessOf(agent.runtime, agent.model);

  return harness === undefined ? undefined : usageLimitAgentOf(harness);
}

function limitEntry<Agent extends LimitedAgent>(
  limit: UsageLimitAgent,
  first: FeedAgentFailed<Agent>,
  rest: readonly FeedAgentFailed<Agent>[],
): FeedAgentFailed<Agent> {
  const newestFirst = [first, ...rest].toSorted((a, b) => b.failedAt - a.failedAt);
  const newest = newestFirst[0] ?? first;

  return {
    ...newest,
    unread: newestFirst.some((each) => each.unread),
    limitReached: { limit, agents: newestFirst.map((each) => each.agent) },
  };
}

export function limitGroupedEntries<Holder, Item extends InboxRow, Agent extends LimitedAgent>(
  entries: readonly FeedEntry<Holder, Item, Agent>[],
): readonly FeedEntry<Holder, Item, Agent>[] {
  const limited = new Map<UsageLimitAgent, [FeedAgentFailed<Agent>, ...FeedAgentFailed<Agent>[]]>();
  const rest: FeedEntry<Holder, Item, Agent>[] = [];

  for (const entry of entries) {
    const limit = entry.kind === FEED_ENTRY.AGENT_FAILED ? limitOf(entry.agent) : undefined;

    const held = limit === undefined ? undefined : limited.get(limit);

    if (entry.kind !== FEED_ENTRY.AGENT_FAILED || limit === undefined) rest.push(entry);
    else if (held === undefined) limited.set(limit, [entry]);
    else held.push(entry);
  }

  return [
    ...rest,
    ...[...limited].map(([limit, [first, ...others]]) => limitEntry(limit, first, others)),
  ];
}

export interface MessageReminder {
  readonly messageId: string;
  readonly due: boolean;
  readonly at?: number;
}

export interface FeedOrder {
  readonly keys: readonly string[];
  readonly due: readonly string[];
}

export interface FeedOrdered<Entry> {
  readonly order: FeedOrder;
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

export const INBOX_FEED_WORDS = {
  MARK_DONE: "Mark done",
  MARKED_DONE: "Marked done",
  NEEDS_YOUR_CALL: "Needs your call",
  NEEDS_YOUR_LOOK: "Needs your look",
  NEW: "New",
  AGENT_FAILED: "Agent failed",
  EARLIER: "Earlier",
  HANDLED: "Handled",
} as const;

export const FEED_SECTION = {
  NEEDS_YOU: "needs-you",
  NEW: "new",
  EARLIER: "earlier",
  HANDLED: "handled",
} as const;

export type FeedSection = (typeof FEED_SECTION)[keyof typeof FEED_SECTION];

export type FeedSectionsOpen = Readonly<Record<FeedSection, boolean>>;

export const FEED_SECTIONS_OPEN_AT_FIRST: FeedSectionsOpen = {
  [FEED_SECTION.NEEDS_YOU]: true,
  [FEED_SECTION.NEW]: true,
  [FEED_SECTION.EARLIER]: true,
  [FEED_SECTION.HANDLED]: false,
};

export interface FeedLaid {
  readonly sections: ReadonlyMap<string, FeedSection>;
  readonly activity: ReadonlyMap<string, number>;
}

export const FEED_NOTHING_LAID: FeedLaid = {
  sections: new Map(),
  activity: new Map(),
};

export interface FeedLaidOut<Entry> {
  readonly laid: FeedLaid;
  readonly needsYou: readonly Entry[];
  readonly needing: number;
  readonly fresh: readonly Entry[];
  readonly earlier: readonly Entry[];
  readonly handled: readonly Entry[];
}

function sectionNow(entry: FeedStanding): FeedSection | undefined {
  if (entry.need !== undefined) return FEED_SECTION.NEEDS_YOU;

  return entry.unread ? FEED_SECTION.NEW : undefined;
}

function sectionHeld(
  held: FeedSection | undefined,
  now: FeedSection | undefined,
): held is FeedSection {
  return held !== undefined && now !== FEED_SECTION.NEEDS_YOU;
}

const NONE_SETTLED = () => false;

export function feedLay<Entry extends FeedStanding>(
  entries: readonly Entry[],
  laid: FeedLaid,
  focus?: string | undefined,
  settled: (entry: Entry) => boolean = NONE_SETTLED,
): FeedLaidOut<Entry> {
  const sections = new Map<string, FeedSection>();
  const activity = new Map(laid.activity);

  const out: Record<FeedSection, Entry[]> = {
    [FEED_SECTION.NEEDS_YOU]: [],
    [FEED_SECTION.NEW]: [],
    [FEED_SECTION.EARLIER]: [],
    [FEED_SECTION.HANDLED]: [],
  };

  for (const entry of entries) {
    const now = sectionNow(entry);
    activity.set(entry.key, activity.get(entry.key) ?? entry.activityAt);
    const held = laid.sections.get(entry.key);

    if (now === undefined && held === undefined && entry.key === focus) {
      out[FEED_SECTION.NEW].push(entry);
      continue;
    }

    const section = sectionHeld(held, now)
      ? held
      : (now ?? (settled(entry) ? FEED_SECTION.HANDLED : FEED_SECTION.EARLIER));

    sections.set(entry.key, section);
    out[section].push(entry);
  }

  return {
    laid: { sections, activity },
    needsYou: out[FEED_SECTION.NEEDS_YOU],
    needing: feedNeedsYouCount(out[FEED_SECTION.NEEDS_YOU]),
    fresh: out[FEED_SECTION.NEW],
    earlier: out[FEED_SECTION.EARLIER],
    handled: out[FEED_SECTION.HANDLED],
  };
}

export interface FeedFresh {
  readonly count: number;
  readonly more: boolean;
  readonly first: { readonly id: string; readonly at: number };
}

interface FreshMessage {
  readonly id: string;
  readonly at: number;
  readonly own: boolean;
  readonly quiet?: boolean;
}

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
          quiet: quietMessage(reply),
        })),
        cut: entry.thread.replyCount > entry.thread.replies.length,
      };
    default:
      return { messages: [], cut: false };
  }
}

export function feedFresh<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
  laid: FeedLaid,
  readerId: string | undefined,
): FeedFresh | undefined {
  const since = laid.activity.get(entry.key);

  if (since === undefined || entry.activityAt <= since) return undefined;
  const { messages, cut } = freshMessages(entry, readerId);
  const wrote = wroteThroughOf(messages) ?? since;

  const landed = messages.filter(
    (each) => each.at > Math.max(since, wrote) && !each.own && each.quiet !== true,
  );

  const more = cut && messages.every((each) => each.at > since);

  const first = landed.reduce<FreshMessage | undefined>(
    (earliest, each) => (earliest === undefined || each.at < earliest.at ? each : earliest),
    undefined,
  );

  return first === undefined
    ? undefined
    : { count: landed.length, more, first: { id: first.id, at: first.at } };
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

export interface FeedEntryRead<Item extends InboxRow> {
  readonly mark: { readonly agentId: string; readonly thread: string | undefined } | undefined;
  readonly alsoAgentIds: readonly string[];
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
        alsoAgentIds: [],
        items: [entry.item],
        dueItems: entry.dueAt === undefined ? [] : [{ item: entry.item, dueAt: entry.dueAt }],
      };
    case FEED_ENTRY.MANAGER_THREAD: {
      const items = entry.asks.map(({ item }) => item);

      return {
        mark: { agentId: entry.thread.agentId, thread: entry.thread.rootId },
        alsoAgentIds: [],
        items,
        dueItems: entry.dueAsks.flatMap(({ itemId, dueAt }) => {
          const item = items.find((each) => each.id === itemId);

          return item === undefined ? [] : [{ item, dueAt }];
        }),
      };
    }

    case FEED_ENTRY.AGENT_FAILED:
      return {
        mark: { agentId: entry.agent.id, thread: undefined },
        alsoAgentIds: (entry.limitReached?.agents ?? [])
          .map((agent) => agent.id)
          .filter((agentId) => agentId !== entry.agent.id),
        items: [],
        dueItems: [],
      };
    default: {
      const unknown: never = entry;

      throw new Error(`A feed entry of no known kind: ${JSON.stringify(unknown)}`);
    }
  }
}
