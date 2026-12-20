import type { InboxDigest } from "./inbox-digest.js";
import { INBOX_ASK_STATUS, type InboxMessage } from "./inbox-wire.js";
import { LATER_SUBJECT, type LaterRow } from "./later-wire.js";
import { LINK_DESTINATION, type LinkDestination } from "./link-grammar.js";

export const LATER_FILTER = {
  OVERDUE: "overdue",
  UPCOMING: "upcoming",
  NO_REMINDER: "no-reminder",
  COMPLETED: "completed",
} as const;

export type LaterFilter = (typeof LATER_FILTER)[keyof typeof LATER_FILTER];

export interface LaterStanding {
  readonly savedAt: number;
  readonly remindAt: number | null;
  readonly completedAt: number | null;
}

type LaterCounts = Readonly<Record<LaterFilter, number>>;

export interface LaterList<Item extends LaterStanding> {
  readonly items: readonly Item[];
  readonly counts: LaterCounts;
}

const OPEN_FILTERS = [LATER_FILTER.OVERDUE, LATER_FILTER.UPCOMING, LATER_FILTER.NO_REMINDER];

export interface LaterThread {
  readonly id: string;
  readonly thread?: readonly InboxMessage[] | undefined;
  readonly digest?: Pick<InboxDigest, "openAsks" | "tail"> | undefined;
}

type LaterHeldRow = Pick<LaterRow, "subject" | "completedAt">;

const NO_REMINDER_LAST = Number.POSITIVE_INFINITY;

function heldOnItem(rows: readonly LaterHeldRow[], itemId: string): string | undefined {
  for (const row of rows) {
    const { subject } = row;

    if (
      row.completedAt === null &&
      subject.kind === LATER_SUBJECT.MESSAGE &&
      subject.itemId === itemId
    )
      return subject.messageId;
  }

  return undefined;
}

function laterOrder(one: LaterStanding, other: LaterStanding): number {
  const due = (one.remindAt ?? NO_REMINDER_LAST) - (other.remindAt ?? NO_REMINDER_LAST);

  if (due !== 0 && !Number.isNaN(due)) return due;

  return other.savedAt - one.savedAt;
}

export function laterFilterOf(item: LaterStanding, now: number): LaterFilter {
  if (item.completedAt !== null) return LATER_FILTER.COMPLETED;

  if (item.remindAt === null) return LATER_FILTER.NO_REMINDER;

  return item.remindAt <= now ? LATER_FILTER.OVERDUE : LATER_FILTER.UPCOMING;
}

export function isDue(item: LaterStanding, now: number): boolean {
  return laterFilterOf(item, now) === LATER_FILTER.OVERDUE;
}

export function laterList<Item extends LaterStanding>(
  items: readonly Item[],
  filter: LaterFilter,
  now: number,
): LaterList<Item> {
  const counts: Record<LaterFilter, number> = {
    [LATER_FILTER.OVERDUE]: 0,
    [LATER_FILTER.UPCOMING]: 0,
    [LATER_FILTER.NO_REMINDER]: 0,
    [LATER_FILTER.COMPLETED]: 0,
  };

  const shown: Item[] = [];

  for (const item of items) {
    const standing = laterFilterOf(item, now);
    counts[standing] += 1;

    if (standing === filter) shown.push(item);
  }

  return { items: shown.toSorted(laterOrder), counts };
}

export function nextDueAt(items: readonly LaterStanding[], now: number): number | undefined {
  let next: number | undefined;

  for (const item of items) {
    if (laterFilterOf(item, now) !== LATER_FILTER.UPCOMING || item.remindAt === null) continue;

    if (next === undefined || item.remindAt < next) next = item.remindAt;
  }

  return next;
}

export function laterShown<Item extends LaterStanding>(
  items: readonly Item[],
  filter: LaterFilter | undefined,
  now: number,
): readonly Item[] {
  const filters = filter === undefined ? OPEN_FILTERS : [filter];

  return filters.flatMap((each) => laterList(items, each, now).items);
}

export type LaterMessageSubject = Extract<
  LaterRow["subject"],
  { kind: typeof LATER_SUBJECT.MESSAGE }
>;

export function laterMessagePlace(subject: LaterMessageSubject): LinkDestination | undefined {
  const { itemId, messageId, taskId, agentId, chatId } = subject;

  if (itemId !== null) return { kind: LINK_DESTINATION.INBOX_ITEM, itemId, messageId };

  if (agentId === null || chatId === null) return undefined;

  return taskId === null
    ? { kind: LINK_DESTINATION.MESSAGE, agentId, messageId: chatId }
    : { kind: LINK_DESTINATION.MESSAGE, taskId, agentId, messageId: chatId };
}

export function laterItemMessage(
  rows: readonly LaterHeldRow[],
  item: LaterThread,
): string | undefined {
  const asks =
    item.thread?.filter((each) => each.ask?.status === INBOX_ASK_STATUS.OPEN) ??
    item.digest?.openAsks ??
    [];

  const messages = item.thread ?? item.digest?.tail ?? [];

  return asks.at(-1)?.id ?? heldOnItem(rows, item.id) ?? messages.at(-1)?.id;
}
