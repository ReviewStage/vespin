import {
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
  type InboxReadAsk,
  inboxThreadOrder,
  inboxWaitsOn,
} from "./inbox-wire.js";

export const INBOX_PREVIEW_TAIL = 6;

export interface InboxDigest {
  readonly tail: readonly InboxMessage[];
  readonly openAsks: readonly InboxMessage[];
  readonly answeredAsk?: InboxReadAsk | undefined;
  readonly allMember: boolean;
  readonly withdrawn: boolean;
  readonly asked: boolean;
}

export type InboxFields = Omit<InboxItem, "thread">;

export type InboxRow = Omit<InboxItem, "thread"> & {
  readonly thread?: undefined;
  readonly digest: InboxDigest;
};

type InboxRowAsking = Pick<InboxRow, "status" | "digest">;

type InboxRowWaiting = InboxRowAsking & Pick<InboxRow, "waitsOn" | "startedBy">;

const rows = new WeakMap<InboxItem, InboxRow>();

const rowLists = new WeakMap<readonly InboxItem[], readonly InboxRow[]>();

function inboxDigestOf(thread: readonly InboxMessage[]): InboxDigest {
  const last = thread.at(-1);
  const answers = last?.answers;

  return {
    tail: thread.slice(-INBOX_PREVIEW_TAIL),
    openAsks: thread.filter((each) => each.ask?.status === INBOX_ASK_STATUS.OPEN),
    answeredAsk:
      answers === undefined ? undefined : thread.find((each) => each.id === answers.ask)?.ask,
    allMember:
      thread.length > 0 &&
      thread.every((message) => message.author === INBOX_MESSAGE_AUTHOR.MEMBER),
    withdrawn: thread.some((each) => each.ask?.status === INBOX_ASK_STATUS.WITHDRAWN),
    asked: thread.some((each) => each.ask !== undefined),
  };
}

export function inboxRowOf(item: InboxItem): InboxRow {
  const kept = rows.get(item);

  if (kept !== undefined) return kept;
  const { thread, ...rest } = item;
  const row: InboxRow = { ...rest, digest: inboxDigestOf(thread ?? []) };
  rows.set(item, row);

  return row;
}

export function inboxAskingThread(item: InboxItem): readonly InboxMessage[] {
  return item.thread ?? inboxRowOf(item).digest.openAsks;
}

const items = new WeakMap<InboxRow, InboxItem>();

export function inboxItemOfRow(row: InboxRow): InboxItem {
  const kept = items.get(row);

  if (kept !== undefined) return kept;
  const { digest: _digest, thread: _none, ...item } = row;
  items.set(row, item);
  rows.set(item, row);

  return item;
}

export function inboxRowsOf(items: readonly InboxItem[]): readonly InboxRow[] {
  const kept = rowLists.get(items);

  if (kept !== undefined) return kept;
  const made = items.map(inboxRowOf);
  rowLists.set(items, made);

  return made;
}

export type InboxItemReads = ReadonlyMap<string, readonly InboxItem[]>;

const readRows = new WeakMap<InboxItemReads, ReadonlyMap<string, readonly InboxRow[]>>();

export function inboxReadRows(read: InboxItemReads): ReadonlyMap<string, readonly InboxRow[]> {
  const kept = readRows.get(read);

  if (kept !== undefined) return kept;
  const made = new Map([...read].map(([holderId, items]) => [holderId, inboxRowsOf(items)]));
  readRows.set(read, made);

  return made;
}

function inboxAsksOpen(row: InboxRowAsking): boolean {
  return row.status === INBOX_STATUS.OPEN && row.digest.openAsks.length > 0;
}

export function inboxAgentsTurn(row: InboxRowAsking): boolean {
  return inboxAsksOpen(row) && row.digest.tail.at(-1)?.author === INBOX_MESSAGE_AUTHOR.MEMBER;
}

export function threadNeedsAnswer(row: InboxRowAsking): boolean {
  return inboxAsksOpen(row) && !inboxAgentsTurn(row);
}

export function threadNeedsReader(row: InboxRowWaiting, readerId: string | undefined): boolean {
  return readerId !== undefined && threadNeedsAnswer(row) && inboxWaitsOn(row)?.userId === readerId;
}

export function inboxDigestThread(digest: InboxDigest): readonly InboxMessage[] {
  const byId = new Map(
    [...digest.openAsks, ...digest.tail].map((message) => [message.id, message] as const),
  );

  return [...byId.values()].sort(inboxThreadOrder);
}

export function inboxThreadOfRow(
  digest: InboxDigest,
  drawn: readonly InboxMessage[] | undefined,
): readonly InboxMessage[] {
  if (drawn === undefined) return inboxDigestThread(digest);

  const drawnIds = new Set(
    drawn.flatMap((message) =>
      message.clientKey === undefined ? [message.id] : [message.id, message.clientKey],
    ),
  );

  const missing = inboxDigestThread(digest).filter((message) => !drawnIds.has(message.id));

  return missing.length === 0 ? drawn : [...drawn, ...missing].sort(inboxThreadOrder);
}

export function inboxRowThread(
  digest: InboxDigest,
  kept: readonly InboxMessage[] | undefined,
): readonly InboxMessage[] {
  if (kept === undefined) return inboxDigestThread(digest);
  const carried = new Map(inboxDigestThread(digest).map((message) => [message.id, message]));

  return inboxThreadOfRow(
    digest,
    kept.map((message) => carried.get(message.id) ?? message),
  );
}

export function inboxRowDrawn(
  row: InboxRow,
  draw: (item: InboxItem) => InboxItem | undefined,
): InboxRow | undefined {
  const { digest, thread: _none, ...fields } = row;
  const carried: InboxItem = { ...fields, thread: inboxDigestThread(digest) };
  const changed = draw(carried);

  if (changed === undefined || changed === carried) return undefined;
  const { thread, ...rest } = changed;
  const drawn = inboxDigestOf(thread ?? []);

  const allMember =
    digest.tail.length === 0 ? drawn.allMember : digest.allMember && drawn.allMember;

  const answeredAsk =
    drawn.answeredAsk ??
    (drawn.tail.at(-1)?.id === digest.tail.at(-1)?.id ? digest.answeredAsk : undefined);

  return {
    ...rest,
    digest: {
      ...drawn,
      answeredAsk,
      allMember,
      withdrawn: digest.withdrawn || drawn.withdrawn,
      asked: digest.asked || drawn.asked,
    },
  };
}
