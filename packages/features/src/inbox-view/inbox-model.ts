import {
  MESSAGE_PART,
  type Message,
  THREAD_AUTHOR,
  THREAD_KIND,
  type Thread,
} from "@repo/wire/thread";
import { FEED_NEED, type FeedNeed, mentionsReader } from "../inbox-feed-model.js";
import type { InboxPerson } from "../inbox-wire.js";
import { MANAGER_CHAT_INTENT, type ManagerChatIntent } from "../manager-chat-live.js";
import { THREAD_FILTER, THREAD_LINE, threadView } from "../thread-view/index.js";

export const INBOX_THREAD_ASK = {
  OPEN: "open",
  ANSWERED: "answered",
  RESOLVED: "resolved",
  WITHDRAWN: "withdrawn",
} as const;

type InboxThreadAsk =
  | {
      readonly state: typeof INBOX_THREAD_ASK.OPEN;
      readonly messageId: string;
      readonly waitsOn?: InboxPerson | undefined;
    }
  | {
      readonly state: Exclude<
        (typeof INBOX_THREAD_ASK)[keyof typeof INBOX_THREAD_ASK],
        typeof INBOX_THREAD_ASK.OPEN
      >;
      readonly messageId: string;
      readonly settledAt: number;
    };

export interface InboxThreadRow {
  readonly thread: Thread;
  readonly messages: readonly Message[];
  readonly intents?: ReadonlyMap<string, ManagerChatIntent> | undefined;
  readonly workspaceId: string;
  readonly agentId: string;
  readonly ask?: InboxThreadAsk | undefined;
  readonly remindAt?: number | undefined;
  readonly setAside?: boolean | undefined;
  readonly doneThrough?: number | undefined;
  readonly pinned?: boolean | undefined;
}

export interface InboxThread<Row extends InboxThreadRow> {
  readonly row: Row;
  readonly activityAt: number;
  readonly unread: boolean;
  readonly need: FeedNeed | undefined;
  readonly putOff: boolean;
  readonly actionable: boolean;
  readonly handled: boolean;
}

export const INBOX_FILTER = {
  ALL: "all",
  WAITING: "waiting",
  UNREAD: "unread",
  WORKSPACE: "workspace",
  MANAGER: "manager",
} as const;

type InboxFilter =
  | {
      readonly kind:
        | typeof INBOX_FILTER.ALL
        | typeof INBOX_FILTER.WAITING
        | typeof INBOX_FILTER.UNREAD;
    }
  | { readonly kind: typeof INBOX_FILTER.WORKSPACE; readonly workspaceId: string }
  | { readonly kind: typeof INBOX_FILTER.MANAGER; readonly agentId: string };

export interface InboxModel<Row extends InboxThreadRow> {
  readonly threads: readonly InboxThread<Row>[];
  readonly badge: number;
}

interface InboxModelInput<Row extends InboxThreadRow> {
  readonly rows: readonly Row[];
  readonly viewerId: string | undefined;
  readonly now: number;
}

interface InboxNews {
  readonly unread: boolean;
  readonly mention: boolean;
  readonly call: boolean;
}

const NO_NEWS: InboxNews = { unread: false, mention: false, call: false };

function writtenBy({ author }: Message, viewerId: string | undefined): boolean {
  return (
    viewerId !== undefined &&
    author.kind === THREAD_AUTHOR.MEMBER &&
    author.member?.userId === viewerId
  );
}

function newestOf(messages: readonly Message[]): number {
  return Math.max(-Infinity, ...messages.map(({ createdAt }) => createdAt));
}

function withdrawnWith({ thread, ask }: InboxThreadRow, message: Message): boolean {
  if (ask?.state !== INBOX_THREAD_ASK.WITHDRAWN) return false;

  return thread.subject.kind === THREAD_KIND.INBOX
    ? message.createdAt <= ask.settledAt
    : message.id === ask.messageId;
}

function mentions({ thread }: InboxThreadRow, message: Message, viewerId: string): boolean {
  if (thread.subject.kind === THREAD_KIND.INBOX && message.author.kind === THREAD_AUTHOR.AGENT) {
    return false;
  }

  return message.parts.some(
    (part) => part.type === MESSAGE_PART.TEXT && mentionsReader(part.text, viewerId),
  );
}

function newsOf(
  row: InboxThreadRow,
  messages: readonly Message[],
  viewerId: string | undefined,
): InboxNews {
  const { thread, intents, ask } = row;
  const { readThrough = -Infinity } = thread;
  const own = messages.filter((message) => writtenBy(message, viewerId));
  const others = messages.filter((message) => !writtenBy(message, viewerId));

  if (newestOf(own) > newestOf(others)) return NO_NEWS;

  const fresh = others.filter(
    (message) => message.createdAt > readThrough && !withdrawnWith(row, message),
  );

  const replies = fresh.filter(({ id }) => id !== thread.parentMessageId);
  const said = replies.length === 0 ? fresh : replies;
  const intentOf = ({ id }: Message) => intents?.get(id);

  return {
    unread: said.some((message) => intentOf(message) !== MANAGER_CHAT_INTENT.QUIET),
    mention:
      viewerId !== undefined &&
      said.some((message) => intentOf(message) === undefined) &&
      fresh.some((message) => mentions(row, message, viewerId)),
    call: said.some(
      (message) => intentOf(message) === MANAGER_CHAT_INTENT.ASK && message.id !== ask?.messageId,
    ),
  };
}

function asksViewer(
  { ask }: InboxThreadRow,
  latest: Message | undefined,
  viewerId: string | undefined,
): boolean {
  return (
    viewerId !== undefined &&
    ask?.state === INBOX_THREAD_ASK.OPEN &&
    ask.waitsOn?.userId === viewerId &&
    (latest === undefined || latest.author.kind === THREAD_AUTHOR.AGENT)
  );
}

function needOf(asked: boolean, mentioned: boolean, due: boolean): FeedNeed | undefined {
  if (asked) return FEED_NEED.ASK;

  if (mentioned) return FEED_NEED.MENTION;

  return due ? FEED_NEED.REMINDER : undefined;
}

function threadOf<Row extends InboxThreadRow>(
  row: Row,
  viewerId: string | undefined,
  now: number,
): InboxThread<Row> {
  const { thread, ask, remindAt, doneThrough } = row;

  const { lines, unread: newSinceRead } = threadView({
    thread,
    messages: row.messages,
    mark: thread,
    pending: [],
    viewerId,
    filter: THREAD_FILTER.ALL,
  });

  const messages = lines.flatMap((line) =>
    line.kind === THREAD_LINE.MESSAGE ? [line.message] : [],
  );

  const news = newSinceRead ? newsOf(row, messages, viewerId) : NO_NEWS;
  const unread = thread.markedUnread === true || news.unread;
  const changedAt = thread.updatedAt ?? Math.max(thread.createdAt, newestOf(messages));
  const due = remindAt !== undefined && remindAt <= now;
  const putOff = row.setAside === true || (remindAt !== undefined && !due);
  const asked = asksViewer(row, messages.at(-1), viewerId) || news.call;
  const need = putOff ? undefined : needOf(asked, news.mention, due);

  return {
    row,
    activityAt: due ? Math.max(changedAt, remindAt) : changedAt,
    unread,
    need,
    putOff,
    actionable: !putOff && (unread || need !== undefined || ask?.state === INBOX_THREAD_ASK.OPEN),
    handled:
      ask === undefined
        ? doneThrough !== undefined && doneThrough >= changedAt
        : ask.state !== INBOX_THREAD_ASK.OPEN,
  };
}

function passes({ row, need, unread }: InboxThread<InboxThreadRow>, filter: InboxFilter): boolean {
  switch (filter.kind) {
    case INBOX_FILTER.ALL:
      return true;
    case INBOX_FILTER.WAITING:
      return need !== undefined;
    case INBOX_FILTER.UNREAD:
      return unread;
    case INBOX_FILTER.WORKSPACE:
      return row.workspaceId === filter.workspaceId;
    case INBOX_FILTER.MANAGER:
      return row.agentId === filter.agentId;
  }
}

function modelOf<Row extends InboxThreadRow>(
  threads: readonly InboxThread<Row>[],
): InboxModel<Row> {
  const waiting = threads.filter((thread) => passes(thread, { kind: INBOX_FILTER.WAITING }));

  return { threads, badge: waiting.length };
}

export function inboxModel<Row extends InboxThreadRow>({
  rows,
  viewerId,
  now,
}: InboxModelInput<Row>): InboxModel<Row> {
  return modelOf(
    rows
      .map((row) => threadOf(row, viewerId, now))
      .toSorted((one, other) => other.activityAt - one.activityAt),
  );
}

export function inboxFiltered<Row extends InboxThreadRow>(
  { threads }: InboxModel<Row>,
  filter: InboxFilter,
): InboxModel<Row> {
  return modelOf(threads.filter((thread) => passes(thread, filter)));
}
