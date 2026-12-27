import {
  MESSAGE_PART,
  type Message,
  THREAD_AUTHOR,
  THREAD_KIND,
  type Thread,
} from "@repo/wire/thread";
import { DESCRIPTION_COMMENT_ENTRY } from "../description-comment-wire.js";
import { MANAGER_CHAT_AUTHOR } from "../manager-chat-live.js";
import { type ChatRunMark, chatRunOpens } from "../manager-chat-view.js";
import {
  cardNewLineOf,
  type NewLineMessage,
  newLineOf,
  splittingReadThrough,
} from "../new-line-model.js";
import type { ReadMarked } from "../read-mark.js";
import { saidToPerson } from "./said-to-person.js";

export const THREAD_FILTER = {
  ALL: "all",
  SAID_TO_PERSON: "said-to-person",
} as const;

type ThreadFilter = (typeof THREAD_FILTER)[keyof typeof THREAD_FILTER];

export const THREAD_LINE = {
  MESSAGE: "message",
  SENDING: "sending",
  REFUSED: "refused",
} as const;

export interface PendingSend {
  readonly clientKey: string;
  readonly parentMessageId?: string | undefined;
  readonly sentAt: number;
  readonly refused?: unknown;
}

interface LinePlace {
  readonly key: string;
  readonly opens: boolean;
  readonly closes: boolean;
}

type ThreadLine<Send> = LinePlace &
  (
    | { readonly kind: typeof THREAD_LINE.MESSAGE; readonly message: Message }
    | {
        readonly kind: typeof THREAD_LINE.SENDING | typeof THREAD_LINE.REFUSED;
        readonly send: Send;
      }
  );

interface ThreadReplies<Send> {
  readonly count: number;
  readonly lines: readonly ThreadLine<Send>[];
}

interface ThreadView<Send> {
  readonly lines: readonly ThreadLine<Send>[];
  readonly replies: ReadonlyMap<string, ThreadReplies<Send>>;
  readonly newFrom: string | undefined;
  readonly unread: boolean;
}

interface ThreadViewInput<Send> {
  readonly thread: Pick<Thread, "subject" | "parentMessageId">;
  readonly messages: readonly Message[];
  readonly replyThreads?: readonly Pick<Thread, "parentMessageId" | "replies">[];
  readonly mark: ReadMarked;
  readonly pending: readonly Send[];
  readonly viewerId: string | undefined;
  readonly filter: ThreadFilter;
}

function byParent<Row extends Pick<PendingSend, "parentMessageId">>(
  rows: readonly Row[],
  opened: string | undefined,
): ReadonlyMap<string | undefined, readonly Row[]> {
  const under = new Map<string | undefined, Row[]>();

  for (const row of rows) {
    const parent = row.parentMessageId === opened ? undefined : row.parentMessageId;
    const held = under.get(parent);

    if (held === undefined) under.set(parent, [row]);
    else held.push(row);
  }

  return under;
}

function standing({ withdrawnAt, turnId }: Message): boolean {
  return withdrawnAt === undefined || turnId !== undefined;
}

function drawn({ parts }: Message): boolean {
  return !parts.every(
    (part) => part.type === MESSAGE_PART.EVENT && part.event === DESCRIPTION_COMMENT_ENTRY.ASKED,
  );
}

function onlyEvents({ parts }: Message): boolean {
  return parts.every((part) => part.type === MESSAGE_PART.EVENT);
}

function writtenBy({ author }: Message, viewerId: string | undefined): boolean {
  return (
    viewerId !== undefined &&
    author.kind === THREAD_AUTHOR.MEMBER &&
    author.member?.userId === viewerId
  );
}

function messageMark(message: Message): ChatRunMark | undefined {
  const { author, createdAt, via } = message;

  if (onlyEvents(message)) return undefined;

  switch (author.kind) {
    case THREAD_AUTHOR.MEMBER:
      return {
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: author.member?.userId ?? null,
        createdAt,
        viaClientId: via?.clientId ?? null,
      };
    case THREAD_AUTHOR.AGENT:
      return {
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorUserId: null,
        authorHandle: author.agentId,
        createdAt,
      };
    case THREAD_AUTHOR.EXTERNAL:
      return undefined;
  }
}

function sendMark(send: PendingSend, viewerId: string | undefined): ChatRunMark | undefined {
  if (send.refused !== undefined) return undefined;

  return {
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: viewerId ?? null,
    createdAt: send.sentAt,
  };
}

function linesOf<Send extends PendingSend>(
  messages: readonly Message[],
  sends: readonly Send[],
  viewerId: string | undefined,
  newFrom?: string,
): readonly ThreadLine<Send>[] {
  const opens = chatRunOpens([
    ...messages.map(messageMark),
    ...sends.map((send) => sendMark(send, viewerId)),
  ]).map((open, at) => open || (newFrom !== undefined && messages[at]?.id === newFrom));

  const place = (key: string, at: number): LinePlace => ({
    key,
    opens: opens[at] ?? true,
    closes: opens[at + 1] ?? true,
  });

  return [
    ...messages.map(
      (message, at): ThreadLine<Send> => ({
        ...place(message.clientKey ?? message.id, at),
        kind: THREAD_LINE.MESSAGE,
        message,
      }),
    ),
    ...sends.map(
      (send, at): ThreadLine<Send> => ({
        ...place(send.clientKey, messages.length + at),
        kind: send.refused === undefined ? THREAD_LINE.SENDING : THREAD_LINE.REFUSED,
        send,
      }),
    ),
  ];
}

function readsFromStart({
  subject,
  parentMessageId,
}: Pick<Thread, "subject" | "parentMessageId">): boolean {
  return subject.kind === THREAD_KIND.INBOX || parentMessageId !== undefined;
}

function threadUnread(
  thread: Pick<Thread, "subject" | "parentMessageId">,
  others: readonly NewLineMessage[],
  { readThrough, markedUnread }: ReadMarked,
): boolean {
  if (markedUnread === true) return true;

  if (readThrough === undefined) return readsFromStart(thread) && others.length > 0;

  return others.some(({ at }) => at > readThrough);
}

function newFromOf(
  { subject, parentMessageId }: Pick<Thread, "subject" | "parentMessageId">,
  lines: readonly NewLineMessage[],
  { readThrough, markedUnread }: ReadMarked,
  unread: boolean,
): string | undefined {
  if (parentMessageId !== undefined) {
    return newLineOf({ root: undefined, replies: lines, unread, readThrough: readThrough ?? null })
      ?.id;
  }

  switch (subject.kind) {
    case THREAD_KIND.MANAGER_CHAT:
      return readThrough === undefined
        ? undefined
        : lines.find(({ at, own }) => at > readThrough && (markedUnread === true || !own))?.id;
    case THREAD_KIND.INBOX:
      return cardNewLineOf({
        root: lines[0],
        replies: lines.slice(1),
        unread,
        readThrough: readThrough === undefined ? null : splittingReadThrough(lines, readThrough),
      })?.id;
    case THREAD_KIND.TRANSCRIPT:
    case THREAD_KIND.DESCRIPTION_COMMENT:
      return undefined;
  }
}

export function threadView<Send extends PendingSend>({
  thread,
  messages,
  replyThreads = [],
  mark,
  pending,
  viewerId,
  filter,
}: ThreadViewInput<Send>): ThreadView<Send> {
  const landed = new Set(messages.flatMap(({ id, clientKey }) => [id, clientKey]));

  const shown = messages
    .filter((message) => standing(message) && drawn(message))
    .flatMap((message) =>
      filter === THREAD_FILTER.ALL ? message : (saidToPerson(message, thread.subject.kind) ?? []),
    )
    .toSorted((one, other) => one.seq - other.seq);

  const sends = pending
    .filter(({ clientKey }) => !landed.has(clientKey))
    .toSorted((one, other) => one.sentAt - other.sentAt);

  const messagesUnder = byParent(shown, thread.parentMessageId);
  const sendsUnder = byParent(sends, thread.parentMessageId);

  const counts = new Map(
    replyThreads.map(({ parentMessageId, replies }) => [parentMessageId, replies?.count ?? 0]),
  );

  const parents = new Set([...messagesUnder.keys(), ...sendsUnder.keys(), ...counts.keys()]);

  const replies = new Map(
    [...parents].flatMap((parent) => {
      if (parent === undefined) return [];
      const held = messagesUnder.get(parent) ?? [];

      return [
        [
          parent,
          {
            count: Math.max(counts.get(parent) ?? 0, held.length),
            lines: linesOf(held, sendsUnder.get(parent) ?? [], viewerId),
          },
        ] as const,
      ];
    }),
  );

  const top = messagesUnder.get(undefined) ?? [];

  const said = top
    .filter((message) => !onlyEvents(message))
    .map(
      (message): NewLineMessage => ({
        id: message.id,
        at: message.createdAt,
        own: writtenBy(message, viewerId),
      }),
    );

  const unread = threadUnread(
    thread,
    said.filter(({ own }) => !own),
    mark,
  );

  const newFrom = newFromOf(thread, said, mark, unread);

  return {
    lines: linesOf(top, sendsUnder.get(undefined) ?? [], viewerId, newFrom),
    replies,
    newFrom,
    unread,
  };
}
