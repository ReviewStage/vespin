import { literalsReadingUnknown, readingUnknownAs } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { refuses } from "./contract/base.js";
import { SCOPE_INBOX_PARTS } from "./inbox-live.js";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  inboxAnswersSchema,
  inboxMessageSchema,
  inboxReadAskSchema,
} from "./inbox-wire.js";
import { LIVE_MODE, LIVE_PARAM, liveRead, liveRows, ORDER } from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  type ManagerChatThreadSummary,
  managerChatAttachmentSchema,
  managerChatIntentRowField,
  managerChatMessageOf,
  managerChatReactionKindSchema,
  slackUnsentRowField,
} from "./manager-chat-live.js";
import {
  MANAGER_CHAT_PIN_ROWS,
  MANAGER_CHAT_PINS_SHOWN,
  MANAGER_THREAD_ROWS,
} from "./manager-threads-live.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR, memberRefSchema } from "./service-wire.js";
import { writeViaRowFields } from "./write-via.js";

export const THREAD_KEY = {
  ITEM: "item",
  CHAT: "chat",
  PINNED: "pinned",
} as const;

export type ThreadKeyKind = (typeof THREAD_KEY)[keyof typeof THREAD_KEY];

export const MESSAGES_PAGE = 50;

export const MESSAGES_REPLIES = 100;

export const MESSAGES_PINNED = MANAGER_CHAT_PINS_SHOWN;

const threadSummarySchema = EffectSchema.Struct({
  count: countedNumber,
  lastAt: EffectSchema.NullOr(countedNumber),
  repliers: EffectSchema.Array(
    EffectSchema.Struct({
      kind: literalsReadingUnknown(Object.values(MANAGER_CHAT_AUTHOR), MANAGER_CHAT_AUTHOR.PERSON),
      userId: EffectSchema.NullOr(EffectSchema.String),
      name: EffectSchema.String,
      picture: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
      firstAt: countedNumber,
    }),
  ),
  asked: EffectSchema.Array(EffectSchema.String),
});

const askedItemSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  agentId: EffectSchema.optionalKey(EffectSchema.String),
  key: EffectSchema.String,
  waitsOn: EffectSchema.optionalKey(memberRefSchema),
  title: EffectSchema.String,
  revision: countedNumber,
  status: literalsReadingUnknown(Object.values(INBOX_STATUS), INBOX_STATUS.CLOSED),
  closedReason: EffectSchema.NullOr(EffectSchema.String),
  closedBy: EffectSchema.NullOr(memberRefSchema),
  settledAt: EffectSchema.NullOr(countedNumber),
  updatedAt: countedNumber,
});

const messageRowSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  itemId: EffectSchema.NullOr(EffectSchema.String),
  agentId: EffectSchema.NullOr(EffectSchema.String),
  chatId: EffectSchema.NullOr(EffectSchema.String),
  seq: countedNumber,
  clientKey: EffectSchema.NullOr(EffectSchema.String),
  author: inboxMessageSchema.fields.author,
  userId: EffectSchema.NullOr(EffectSchema.String),
  name: EffectSchema.NullOr(EffectSchema.String),
  ...writeViaRowFields,
  text: EffectSchema.String,
  itemText: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  ask: readingUnknownAs(EffectSchema.NullOr(inboxReadAskSchema), null),
  answers: EffectSchema.NullOr(inboxAnswersSchema),
  addresseeId: EffectSchema.NullOr(EffectSchema.String),
  addresseeName: EffectSchema.NullOr(EffectSchema.String),
  attachments: EffectSchema.Array(managerChatAttachmentSchema),
  threadRoot: EffectSchema.NullOr(EffectSchema.String),
  broadcast: EffectSchema.Boolean,
  ...managerChatIntentRowField,
  turnId: EffectSchema.NullOr(EffectSchema.String),
  lineId: EffectSchema.NullOr(EffectSchema.String),
  growing: EffectSchema.Boolean,
  createdAt: countedNumber,
  editedAt: EffectSchema.NullOr(countedNumber),
  reactionKinds: EffectSchema.Array(managerChatReactionKindSchema),
  reactionCounts: EffectSchema.Array(countedNumber),
  reactionsReacted: EffectSchema.Array(EffectSchema.Boolean),
  reactionEmoji: EffectSchema.Array(EffectSchema.String),
  reactorKinds: EffectSchema.Array(managerChatReactionKindSchema),
  reactorNames: EffectSchema.Array(EffectSchema.String),
  reactorUserIds: EffectSchema.Array(EffectSchema.String),
  pinnedAt: EffectSchema.NullOr(countedNumber),
  pinnedByName: EffectSchema.NullOr(EffectSchema.String),
  pinnedById: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  thread: EffectSchema.NullOr(threadSummarySchema),
  slackMirrored: EffectSchema.Boolean,
  slackThreadUrl: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  slackWritten: EffectSchema.optionalKey(EffectSchema.Boolean),
  slackMessageUrl: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  slackAuthorPicture: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  ...slackUnsentRowField,
  item: EffectSchema.optionalKey(EffectSchema.NullOr(askedItemSchema)),
  settlesAsk: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type MessageRow = typeof messageRowSchema.Type;

export const MESSAGES_READ = liveRead({
  name: "messages",
  path: HOSTED_SERVICE_PATH.LIVE_MESSAGES,
  params: {
    kind: LIVE_PARAM.TEXT,
    id: LIVE_PARAM.ID,
    root: LIVE_PARAM.OPTIONAL_TEXT,
    before: LIVE_PARAM.OPTIONAL_TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  query: { kind: EffectSchema.Literals(Object.values(THREAD_KEY)) },
  mode: LIVE_MODE.DELTA,
  parts: {
    messages: liveRows({ row: messageRowSchema, key: "id", order: [["seq", ORDER.DESC]] }),
    asks: liveRows({
      row: messageRowSchema,
      key: "id",
      order: [["seq", ORDER.DESC]],
      optional: true,
    }),
    replies: liveRows({
      row: messageRowSchema,
      key: "id",
      order: [["seq", ORDER.DESC]],
      optional: true,
    }),
    files: SCOPE_INBOX_PARTS.files,
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export const MANAGER_THREAD_ROWS_READ = liveRead({
  name: "managerThreadRows",
  path: HOSTED_SERVICE_PATH.LIVE_MANAGER_THREAD_ROWS,
  params: {
    before: LIVE_PARAM.OPTIONAL_TEXT,
    claims: LIVE_PARAM.SERVED,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.DELTA,
  parts: {
    threads: MANAGER_THREAD_ROWS,
    messages: MESSAGES_READ.parts.messages,
    files: MESSAGES_READ.parts.files,
  },
});

export const MANAGER_CHAT_PIN_ROWS_READ = liveRead({
  name: "managerChatPinRows",
  path: HOSTED_SERVICE_PATH.LIVE_MANAGER_CHAT_PIN_ROWS,
  params: {
    id: LIVE_PARAM.ID,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.DELTA,
  parts: {
    threads: MANAGER_CHAT_PIN_ROWS,
    messages: MESSAGES_READ.parts.messages,
    files: MESSAGES_READ.parts.files,
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

function threadOfRow(thread: MessageRow["thread"]): ManagerChatThreadSummary | undefined {
  if (thread === null) return undefined;

  return {
    count: thread.count,
    lastAt: thread.lastAt,
    asked: thread.asked,
    repliers: thread.repliers.map(({ kind, userId, name, picture, firstAt }) =>
      kind === MANAGER_CHAT_AUTHOR.AGENT
        ? { kind, name, firstAt }
        : {
            kind,
            userId,
            name,
            firstAt,
            ...(picture === undefined || picture === null || picture === ""
              ? undefined
              : { picture }),
          },
    ),
  };
}

export function chatMessageOfRow(row: MessageRow): ManagerChatLiveMessage {
  const member = row.author === INBOX_MESSAGE_AUTHOR.MEMBER;

  const message = managerChatMessageOf({
    id: row.chatId ?? row.id,
    seq: row.seq,
    clientKey: row.clientKey ?? row.id,
    authorKind: member ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: row.userId,
    authorName: row.name ?? "",
    viaClientId: row.viaClientId ?? null,
    viaName: row.viaName ?? null,
    text: row.text,
    attachments: row.attachments,
    threadRoot: row.threadRoot,
    broadcast: row.broadcast,
    ...(row.intent === undefined ? undefined : { intent: row.intent }),
    turnId: row.turnId,
    lineId: row.lineId,
    inboxMessageId: row.itemId !== null && member ? row.id : null,
    answers: row.answers,
    ...(row.settlesAsk === true ? { settlesAsk: true } : undefined),
    createdAt: row.createdAt,
    editedAt: row.editedAt,
    reactionKinds: row.reactionKinds,
    reactionCounts: row.reactionCounts,
    reactionsReacted: row.reactionsReacted,
    reactionEmoji: row.reactionEmoji,
    reactorKinds: row.reactorKinds,
    reactorNames: row.reactorNames,
    reactorUserIds: row.reactorUserIds,
    pinnedAt: row.pinnedAt,
    pinnedByName: row.pinnedByName,
    pinnedById: row.pinnedById ?? null,
    slackMirrored: row.slackMirrored,
    slackThreadUrl: row.slackThreadUrl ?? null,
    ...(row.slackWritten === undefined ? undefined : { slackWritten: row.slackWritten }),
    slackMessageUrl: row.slackMessageUrl ?? null,
    slackAuthorPicture: row.slackAuthorPicture ?? null,
    slackUnsent: row.slackUnsent ?? null,
  });

  const thread = threadOfRow(row.thread);

  return thread === undefined ? message : { ...message, thread };
}
