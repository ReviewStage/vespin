import type { AgentAttachment } from "./agent-wire.js";
import { base64PictureSize, type ImageDimensions } from "./image-signature.js";
import { type InboxRow, inboxRowDrawn } from "./inbox-digest.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_SETTLED_REASON,
  INBOX_STATUS,
  INBOX_STATUS_MOVES,
  type InboxAnswers,
  type InboxItem,
  type InboxMessage,
  statusesMovingTo,
} from "./inbox-wire.js";

const PICTURE_TYPE = "image/";

const ANSWERABLE = statusesMovingTo(INBOX_STATUS_MOVES, INBOX_STATUS.ANSWERED);

export interface InboxReader {
  readonly userId: string;
  readonly name: string;
}

function openAskId(item: InboxItem): string | undefined {
  return item.thread?.findLast((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN)?.id;
}

function asksSetup(item: InboxItem, askId: string): boolean {
  return (item.thread ?? []).some(
    (message) => message.id === askId && message.ask?.type === INBOX_ASK.SETUP,
  );
}

export function asksOpen(item: InboxItem, askId: string): boolean {
  return (item.thread ?? []).some(
    (message) => message.id === askId && message.ask?.status === INBOX_ASK_STATUS.OPEN,
  );
}

type SettledStanding =
  | { readonly status: typeof INBOX_ASK_STATUS.ANSWERED }
  | {
      readonly status: typeof INBOX_ASK_STATUS.WITHDRAWN;
      readonly withdrawnAt: number;
      readonly withdrawnBy?: string;
    };

function settledThread(
  thread: readonly InboxMessage[],
  askId: string,
  standing: SettledStanding,
  after: readonly InboxMessage[],
): readonly InboxMessage[] {
  const settled = thread.map((message) =>
    message.id === askId && message.ask !== undefined
      ? { ...message, ask: { ...message.ask, ...standing } }
      : message,
  );

  return [...settled, ...after];
}

export function acknowledgedNow(
  item: InboxItem,
  reader: InboxReader | undefined,
  now: number,
): InboxItem {
  return {
    ...item,
    status: INBOX_STATUS.ANSWERED,
    ...(reader === undefined ? undefined : { answeredBy: reader }),
    settledAt: now,
    unread: false,
  };
}

export function handedOffNow(
  item: InboxItem,
  reader: InboxReader | undefined,
  now: number,
): InboxItem {
  return {
    ...closedNow(item, reader, now),
    closedReason: INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF,
  };
}

export function repliedNow(
  item: InboxItem,
  revision: number | undefined,
  reader: InboxReader | undefined,
  at: number,
): InboxItem {
  const { markedUnread: _marked, ...rest } = item;
  const replied = { ...rest, updatedAt: Math.max(item.updatedAt, at), unread: false };

  const nods =
    revision === item.revision && openAskId(item) === undefined && ANSWERABLE.includes(item.status);

  return nods ? acknowledgedNow(replied, reader, at) : replied;
}

function filesNamed(files: readonly InboxSendingFile[] | undefined) {
  return files === undefined || files.length === 0
    ? undefined
    : {
        files: files.map(({ attachmentId, name, mediaType }) => ({
          attachmentId,
          name,
          mediaType,
        })),
      };
}

export function answeredNow(
  item: InboxItem,
  sent: {
    readonly key: string;
    readonly text: string;
    readonly answers: InboxAnswers;
    readonly files?: readonly InboxSendingFile[] | undefined;
  },
  reader: InboxReader | undefined,
  now: number,
): InboxItem {
  const reply: InboxMessage = {
    id: sent.key,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    ...(reader === undefined ? undefined : { member: reader }),
    text: sent.text,
    answers: sent.answers,
    ...filesNamed(sent.files),
    clientKey: sent.key,
    createdAt: now,
  };

  const thread = settledThread(
    item.thread ?? [],
    sent.answers.ask,
    { status: INBOX_ASK_STATUS.ANSWERED },
    [reply],
  );

  return {
    ...acknowledgedNow(item, reader, now),
    thread,
    updatedAt: Math.max(item.updatedAt, now),
  };
}

export function closedNow(
  item: InboxItem,
  reader: InboxReader | undefined,
  now: number,
): InboxItem {
  const askId = openAskId(item);

  const thread =
    item.thread === undefined || askId === undefined
      ? undefined
      : settledThread(
          item.thread,
          askId,
          {
            status: INBOX_ASK_STATUS.WITHDRAWN,
            withdrawnAt: now,
            ...(reader === undefined ? undefined : { withdrawnBy: reader.userId }),
          },
          [],
        );

  return {
    ...item,
    status: INBOX_STATUS.CLOSED,
    ...(reader === undefined ? undefined : { closedBy: reader }),
    ...(thread === undefined ? undefined : { thread }),
    settledAt: now,
    updatedAt: Math.max(item.updatedAt, now),
    unread: false,
  };
}

export function takenBackNow(item: InboxItem, now: number): InboxItem {
  const askId = item.thread?.findLast(
    (message) =>
      message.ask?.status === INBOX_ASK_STATUS.WITHDRAWN &&
      message.ask.withdrawnReason === undefined,
  )?.id;

  const thread = item.thread?.map((message) => {
    if (message.id !== askId || message.ask === undefined) return message;
    const { withdrawnAt: _at, withdrawnBy: _by, ...ask } = message.ask;

    return { ...message, ask: { ...ask, status: INBOX_ASK_STATUS.OPEN } };
  });

  const { answeredBy: _answered, closedBy: _closed, settledAt: _settled, ...open } = item;

  return {
    ...open,
    status: INBOX_STATUS.OPEN,
    ...(thread === undefined || item.status !== INBOX_STATUS.CLOSED ? undefined : { thread }),
    updatedAt: Math.max(item.updatedAt, now),
  };
}

export const INBOX_SENDING = {
  REPLY: "reply",
  CLOSE: "close",
} as const;

export interface InboxSendingFile {
  readonly attachmentId: string;
  readonly name: string;
  readonly mediaType: string;
  readonly base64: string;
  readonly pictureSize?: ImageDimensions | undefined;
}

export interface InboxHeldFile {
  readonly contentType: string;
  readonly base64: string;
  readonly pictureSize?: ImageDimensions | undefined;
}

export type InboxSending =
  | {
      readonly kind: typeof INBOX_SENDING.REPLY;
      readonly key: string;
      readonly text: string;
      readonly answers?: InboxAnswers | undefined;
      readonly files?: readonly InboxSendingFile[] | undefined;
      readonly revision?: number | undefined;
      readonly at: number;
    }
  | { readonly kind: typeof INBOX_SENDING.CLOSE; readonly revision: number; readonly at: number };

function sendingDrawn(
  item: InboxItem,
  sending: InboxSending,
  reader: InboxReader | undefined,
): InboxItem {
  if (sending.kind === INBOX_SENDING.CLOSE) {
    return item.status === INBOX_STATUS.OPEN && item.revision <= sending.revision
      ? closedNow(item, reader, sending.at)
      : item;
  }

  const thread = item.thread ?? [];

  if (thread.some(({ id, clientKey }) => id === sending.key || clientKey === sending.key)) {
    return item;
  }

  const { key, text, answers, files, revision, at } = sending;

  if (answers !== undefined) {
    return asksOpen(item, answers.ask) && !asksSetup(item, answers.ask)
      ? answeredNow(item, { key, text, answers, files }, reader, at)
      : item;
  }

  const reply: InboxMessage = {
    id: key,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    ...(reader === undefined ? undefined : { member: reader }),
    text,
    ...filesNamed(files),
    clientKey: key,
    createdAt: at,
  };

  return repliedNow({ ...item, thread: [...thread, reply] }, revision, reader, at);
}

export function inboxSendingFiles(
  key: string,
  attachments: readonly AgentAttachment[],
): readonly InboxSendingFile[] {
  return attachments.map((attachment, place) => ({
    attachmentId: `${key.slice(0, 24)}${place.toString(16).padStart(12, "0")}`,
    name: attachment.name,
    mediaType: attachment.mediaType,
    base64: attachment.data,
    pictureSize: attachment.mediaType.startsWith(PICTURE_TYPE)
      ? base64PictureSize(attachment.data)
      : undefined,
  }));
}

function carriedFile(
  replies: readonly InboxSending[],
  thread: readonly InboxMessage[],
  attachmentId: string,
): InboxSendingFile | undefined {
  const carried = thread.find(
    ({ clientKey, files }) =>
      clientKey !== undefined && files?.some((file) => file.attachmentId === attachmentId),
  );

  const reply = replies.find(
    (each) => each.kind === INBOX_SENDING.REPLY && each.key === carried?.clientKey,
  );

  const place = carried?.files?.findIndex((file) => file.attachmentId === attachmentId) ?? -1;
  const read = carried?.files?.[place];
  const sent = reply?.kind === INBOX_SENDING.REPLY ? reply.files?.[place] : undefined;

  return read !== undefined && sent?.name === read.name && sent.mediaType === read.mediaType
    ? sent
    : undefined;
}

export function inboxSendingFile(
  sending: Iterable<InboxSending>,
  attachmentId: string,
  thread: readonly InboxMessage[] = [],
): InboxHeldFile | undefined {
  const replies = [...sending];

  const drawn = replies
    .flatMap((each) => (each.kind === INBOX_SENDING.REPLY ? (each.files ?? []) : []))
    .find((held) => held.attachmentId === attachmentId);

  const file = drawn ?? carriedFile(replies, thread, attachmentId);

  return file === undefined
    ? undefined
    : { contentType: file.mediaType, base64: file.base64, pictureSize: file.pictureSize };
}

export function inboxSendingDrawn(
  item: InboxItem,
  sending: readonly InboxSending[],
  reader: InboxReader | undefined,
): InboxItem {
  return sending.reduce((drawn, each) => sendingDrawn(drawn, each, reader), item);
}

export function inboxRowSendingDrawn(
  row: InboxRow,
  sending: readonly InboxSending[],
  taken: ReadonlySet<string>,
  reader: InboxReader | undefined,
): InboxRow {
  const newest = row.digest.tail.at(-1)?.createdAt;

  const standing = sending.filter(
    (each) =>
      each.kind !== INBOX_SENDING.REPLY ||
      !taken.has(each.key) ||
      newest === undefined ||
      newest < each.at,
  );

  if (standing.length === 0) return row;

  return inboxRowDrawn(row, (item) => inboxSendingDrawn(item, standing, reader)) ?? row;
}
