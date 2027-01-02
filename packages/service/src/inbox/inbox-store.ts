import { LIVE_COUNT, liveKeysBound, liveKeysIn } from "@repo/database/core/live-statement";
import { MemberDatabaseSchema, ScopedDatabaseSchema } from "@repo/database/core/member-database";
import {
  Database,
  type DatabaseClient,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "@repo/database/core/query";
import {
  type MemberDatabase,
  memberDb,
  type ScopedDatabase,
  scopedDb,
} from "@repo/database/core/scoped-db";
import { CURRENT_TXID } from "@repo/database/core/txid";
import { AGENT_SHOWN_NAME, containing } from "@repo/database/models/agent-store";
import { deletingAttachments } from "@repo/database/models/attachment-blob-tombstones";
import {
  type AttachmentBody,
  attachmentBodyFields,
  attachmentBodyOf,
  type StoredAttachment,
  StoredAttachmentSchema,
  storedAttachmentColumns,
} from "@repo/database/models/attachment-body";
import { InstantColumnSchema } from "@repo/database/models/columns";
import {
  deletingCommentThreads,
  threadsOnInboxMessage,
} from "@repo/database/models/comment-thread-delete";
import {
  armDueCheck,
  DUE_CHECK_KIND,
  transactionArmingDueChecks,
} from "@repo/database/models/due-checks";
import { fromMessageReachedBy, threadFromMessage } from "@repo/database/models/from-message";
import { AGENT_HOME_REPOSITORY } from "@repo/database/models/home-repository";
import { deletingInboxItems } from "@repo/database/models/inbox-item-delete";
import {
  dropInboxMessageVersion,
  keepInboxMessageVersions,
} from "@repo/database/models/inbox-message-versions";
import { settlementColumns } from "@repo/database/models/inbox-settle";
import {
  MANAGER_CHAT_OUTCOME,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { deleteThreadMessageQuotes } from "@repo/database/models/message-quotes";
import { linkOrigins, readAgentOriginsUngated } from "@repo/database/models/origins";
import {
  QUIET_TASK_SUBJECT,
  quietTaskChecksTried,
  tasksHeldByManagerAsk,
} from "@repo/database/models/task-stalls";
import {
  ASK_MARK,
  markAsksInThreads,
  threadMark,
  threadMarkIs,
} from "@repo/database/models/thread-reads";
import {
  agentReachableBy,
  agentReadableBy,
  firstTaskReader,
  isWorkspaceMember,
  itemReachableBy,
} from "@repo/database/models/workspace-store";
import { writeReceiptKept, writeReceiptUndone } from "@repo/database/models/write-receipts";
import { ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { READ_STATE_TARGET, type ReadStateTargetKind } from "@repo/database/read-state-vocabulary";
import { agentPullRequest } from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment, servedColumns } from "@repo/database/schemas/attachment";
import { member, oauthClient, organization, user } from "@repo/database/schemas/auth";
import { automation } from "@repo/database/schemas/automation";
import { inboxItem } from "@repo/database/schemas/inbox";
import { chatColumnsOf, inboxMessage } from "@repo/database/schemas/inbox-message";
import { inboxMessageAlias } from "@repo/database/schemas/inbox-message-alias";
import { laterItem } from "@repo/database/schemas/later-item";
import { readState } from "@repo/database/schemas/read-state";
import { task } from "@repo/database/schemas/task";
import { taskBlock } from "@repo/database/schemas/task-block";
import {
  CLOSE_NOTICE,
  type CloseNotice,
  INBOX_ATTACHMENT_KIND,
} from "@repo/database/storage-vocabulary";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  attachmentSync,
  inboxItemSync,
  inboxMessageSync,
  laterItemSync,
  memberSync,
  readStateSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import type { AccountInboxEntry, AccountInboxTask } from "@repo/features/account-inbox-wire";
import {
  AGENT_KIND,
  type AgentAttachment,
  type AgentKind,
  fromMessageSchema,
} from "@repo/features/agent-wire";
import type { ConversationMediaType } from "@repo/features/conversation-picture-wire";
import { imageDimensions, sniffImageType } from "@repo/features/image-signature";
import {
  INBOX_PICTURE_IN_WORDS,
  type InboxItemPlace,
  inboxAttachmentAddress,
  inboxPictureDestination,
} from "@repo/features/inbox-attachment-link";
import {
  ACCOUNT_INBOX_READ,
  INBOX_ITEMS_READ,
  INBOX_OLDER_PAGE_SIZE,
  INBOX_SEARCH_LIMIT,
  SCOPE_INBOX_PARTS,
} from "@repo/features/inbox-live";
import {
  addressedToOf,
  fieldValueWords,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_ASK_STATUS_MOVES,
  INBOX_BOUNDS,
  INBOX_FILE_TYPE,
  INBOX_MESSAGE_AUTHOR,
  INBOX_SETTLED_REASON,
  INBOX_STATUS,
  INBOX_STATUS_MOVES,
  INBOX_WIRE_VERSION,
  type InboxAnswers,
  type InboxAsk,
  type InboxAskStanding,
  type InboxAskStatus,
  type InboxFileType,
  type InboxItem,
  type InboxItemHome,
  type InboxMessage,
  type InboxSlackAuthor,
  type InboxStatus,
  inboxAnswersRefusal,
  inboxAnswersSchema,
  inboxFileOfRow,
  inboxReadAskSchema,
  inboxReplacementSchema,
  inboxSlackAuthorSchema,
  knownAsk,
  standingAsk,
  statusesMovingTo,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { INBOX_RECENT } from "@repo/features/live-wire";
import { chatAskMessage } from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { insideCode } from "@repo/features/mention-link";
import { NO_OWNER } from "@repo/features/owner-wire";
import { unreadThroughOf } from "@repo/features/read-mark";
import {
  type RecordingComparisonWire,
  type RecordingMark,
  recordingComparisonSchema,
  recordingMarksReadSchema,
  recordingMarksSchema,
} from "@repo/features/recording-wire";
import { searchTokens } from "@repo/features/search-tokens";
import { TASK_STATUS } from "@repo/features/task-wire";
import {
  MP4_TYPE,
  PLAYABLE_VIDEO_TYPE,
  type PlayableVideoType,
  playableVideoTypeSchema,
} from "@repo/features/video-signature";
import { withVia, writeViaRowFields } from "@repo/features/write-via";
import { isUuid, Viewer } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  getTableName,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lte,
  max,
  ne,
  not,
  notExists,
  notInArray,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { type AnyPgColumn, type AnyPgTable, alias, type SelectedFields } from "drizzle-orm/pg-core";
import { Data, DateTime, Duration, Effect, Option, Result, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import type { AgentViewer } from "../agents/answer-reach.js";
import { causeOfThread, linkCause, type WorkCause } from "../agents/coder-host/from-message.js";
import { viaClientOf } from "../auth/caller-connection.js";
import {
  clearThreadReminders,
  finishSettledAsksLater,
  laterReminderOf,
  laterReminderRow,
  messageInThread,
  remindThreadMessage,
  type ThreadMessages,
} from "../later/later-reminders.js";
import { columnAs, liveRowsStatement, outerJoined } from "../live/live-read-binding.js";
import { messageShown, wordlessNote } from "../live/manager-chat-rows.js";
import {
  type AttachmentUploads,
  type LandedUpload,
  phoneCopyType,
  putAttachment,
  withAttachmentUploads,
} from "../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../storage/blob-store.js";
import type { SyncMoved } from "../sync/live-query.js";
import { CHAT_THREAD, REPLACED_BY, REPLACED_IN_THREAD } from "./replaced-by.js";
import { INBOX_UNDO_WINDOW } from "./undo-window.js";

export type InboxStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export type InboxFileWriteEffect<A> = Effect.Effect<
  A,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
>;

export interface InboxAgent {
  readonly userId: string;
  readonly taskId: string | null;
  readonly agentId: string;
}

export const INBOX_POST_REFUSAL = {
  NO_AGENT: "no-agent",
  NO_TITLE: "no-title",
  NO_ADDRESSEE: "no-addressee",
  ADDRESSEE_CANNOT_SEE: "addressee-cannot-see",
} as const;

export type InboxPostRefusal = (typeof INBOX_POST_REFUSAL)[keyof typeof INBOX_POST_REFUSAL];

export interface InboxStamp {
  readonly id: string;
  readonly revision: number;
  readonly status: InboxItem["status"];
  readonly updatedAt: number;
  readonly touched: number;
  readonly unread: boolean;
  readonly waitsOn: string;
}

export interface StoredInboxItem {
  readonly item: InboxItem;
  readonly answerKey: string | null;
  readonly closeNotice: CloseNotice | null;
}

interface HeldFile {
  readonly bytes: Uint8Array;
  readonly mp4Bytes?: Uint8Array | undefined;
  readonly stored?: StoredAttachment | undefined;
}

interface LandedFile {
  readonly landed: LandedUpload;
  readonly stored: StoredAttachment;
}

type FileContent = HeldFile | LandedFile;

type InboxImage = { readonly contentType: ConversationMediaType } & FileContent;

export type StoredInboxImage = InboxImage & { readonly stored: StoredAttachment };

interface MessageFile {
  readonly name: string;
  readonly contentType: InboxFileType;
  readonly stored: StoredAttachment;
  readonly width: number | null;
  readonly height: number | null;
  readonly marks?: readonly RecordingMark[];
  readonly comparison?: RecordingComparisonWire;
}

type MessageFileToKeep = {
  readonly name: string;
  readonly contentType: InboxFileType;
  readonly marks?: readonly RecordingMark[];
} & FileContent;

export interface InboxFile {
  readonly contentType: InboxFileType;
  readonly bytes: Uint8Array;
}

export type InboxItemWritten = InboxItem & { readonly txid?: string };

export interface InboxMarked {
  readonly txid?: string;
}

const inboxFileTypeSchema = Schema.Literals(Object.values(INBOX_FILE_TYPE));

const ITEM_ID = sql`${sql.identifier(getTableName(inboxItem))}.${sql.identifier(inboxItem.id.name)}`;

function qualified(table: AnyPgTable, column: AnyPgColumn): SQL {
  return sql`${sql.identifier(getTableName(table))}.${sql.identifier(column.name)}`;
}

const MESSAGE = {
  id: qualified(inboxMessage, inboxMessage.id),
  author: qualified(inboxMessage, inboxMessage.author),
  userId: qualified(inboxMessage, inboxMessage.userId),
  text: sql`coalesce(${qualified(inboxMessage, inboxMessage.itemText)}, ${qualified(inboxMessage, inboxMessage.text)})`,
  ask: qualified(inboxMessage, inboxMessage.ask),
  answers: qualified(inboxMessage, inboxMessage.answers),
  addresseeId: qualified(inboxMessage, inboxMessage.addresseeId),
  clientKey: qualified(inboxMessage, inboxMessage.clientKey),
  slackAuthor: qualified(inboxMessage, inboxMessage.slackAuthor),
  viaClientId: qualified(inboxMessage, inboxMessage.viaClientId),
  createdAt: qualified(inboxMessage, inboxMessage.createdAt),
};

const VIA_NAME = sql<
  string | null
>`(select "name" from ${oauthClient} where ${oauthClient.clientId} = ${MESSAGE.viaClientId})`;

const PAIRED_AFTER = sql.identifier("paired_after");

function pairedAfterColumn(column: AnyPgColumn): SQL {
  return sql`${PAIRED_AFTER}.${sql.identifier(column.name)}`;
}

const NOT_A_PAIRED_BEFORE = sql`not exists (select 1 from ${attachment} as ${PAIRED_AFTER} where ${pairedAfterColumn(attachment.inboxMessageId)} = ${qualified(attachment, attachment.inboxMessageId)} and ${pairedAfterColumn(attachment.comparison)} ->> 'beforeId' = ${qualified(attachment, attachment.id)}::text)`;

const MESSAGE_FILES = sql`(select coalesce(jsonb_agg(jsonb_build_object('attachmentId', ${attachment.id}, 'name', ${attachment.name}, 'mediaType', ${attachment.contentType}, 'width', ${attachment.width}, 'height', ${attachment.height}, 'marks', ${attachment.marks}, 'comparison', ${attachment.comparison}) order by ${attachment.position}), '[]'::jsonb) from ${attachment} where ${attachment.inboxMessageId} = ${MESSAGE.id} and ${NOT_A_PAIRED_BEFORE})`;

function messagesAs(select: SQL): SQL {
  return sql`(${select}) as ${sql.identifier(getTableName(inboxMessage))}`;
}

const sibling = alias(inboxMessage, "sibling");

const windowItem = alias(inboxItem, "window_item");

function windowMessages(itemOf: SQL): SQL {
  const ofItem = eq(sibling.itemId, itemOf);

  const latest = queryBuilder
    .select({ id: sibling.id })
    .from(sibling)
    .where(and(ofItem, messageShown(sibling)))
    .orderBy(desc(sibling.createdAt), desc(sibling.id))
    .limit(INBOX_BOUNDS.MAX_MESSAGES_READ);

  const first = queryBuilder
    .select({ id: sibling.id })
    .from(sibling)
    .where(ofItem)
    .orderBy(sibling.createdAt, sibling.id)
    .limit(1);

  const openAsk = queryBuilder
    .select({ id: windowItem.openAskMessageId })
    .from(windowItem)
    .where(eq(windowItem.id, itemOf));

  return (
    or(inArray(MESSAGE.id, latest), inArray(MESSAGE.id, first), inArray(MESSAGE.id, openAsk)) ??
    sql`false`
  );
}

export function itemWindowMessages(): SQL {
  return windowMessages(qualified(inboxMessage, inboxMessage.itemId));
}

const THREAD_MESSAGES = messagesAs(
  sql`select * from ${inboxMessage} where ${inboxMessage.itemId} = ${ITEM_ID} and ${windowMessages(ITEM_ID)} and ${messageShown(inboxMessage)}`,
);

const ADDRESSEE_NAME = sql<
  string | null
>`(select "name" from ${user} where ${user.id} = ${MESSAGE.addresseeId})`;

function ownClientKey(readerId: string): SQL<string | null> {
  return sql<
    string | null
  >`case when ${MESSAGE.userId} = ${readerId} then ${MESSAGE.clientKey} end`;
}

function messagesOf(source: SQL, readerId: string): SQL<unknown> {
  return sql<unknown>`(select coalesce(jsonb_agg(jsonb_build_object('id', ${MESSAGE.id}, 'author', ${MESSAGE.author}, 'userId', ${MESSAGE.userId}, 'name', (select "name" from ${user} where ${user.id} = ${MESSAGE.userId}), 'text', ${MESSAGE.text}, 'files', ${MESSAGE_FILES}, 'ask', ${MESSAGE.ask}, 'answers', ${MESSAGE.answers}, 'addresseeId', ${MESSAGE.addresseeId}, 'addresseeName', ${ADDRESSEE_NAME}, 'clientKey', ${ownClientKey(readerId)}, 'slackAuthor', ${MESSAGE.slackAuthor}, 'viaClientId', ${MESSAGE.viaClientId}, 'viaName', ${VIA_NAME}, 'createdAt', floor(extract(epoch from ${MESSAGE.createdAt}) * 1000)::bigint) order by ${MESSAGE.createdAt}, ${MESSAGE.id}), '[]'::jsonb) from ${source})`;
}

const SETTLED = sql`${inboxItem.status} <> ${INBOX_STATUS.OPEN}`;

const TOUCHED = sql<number>`${inboxItem.touched} + 1`;

const NOTICE = sql`${inboxItem.openAskMessageId} is null`;

const ASKING = sql<boolean>`(${inboxItem.status} = ${INBOX_STATUS.OPEN} and not (${NOTICE}))`;

const AGENTS_TURN = sql<boolean>`(${ASKING} and ${inboxItem.memberWroteLast})`;

const ITEM_TABLE = sql.identifier(getTableName(inboxItem));
const ITEM_UPDATED_AT = sql`${ITEM_TABLE}.${sql.identifier(inboxItem.updatedAt.name)}`;
const ITEM_READ_THROUGH = sql`${ITEM_TABLE}.${sql.identifier(inboxItem.readThrough.name)}`;

const READ = {
  userId: qualified(readState, readState.userId),
  targetKind: qualified(readState, readState.targetKind),
  targetId: qualified(readState, readState.targetId),
  scopeId: qualified(readState, readState.scopeId),
  readThrough: qualified(readState, readState.readThrough),
  markedUnread: qualified(readState, readState.markedUnread),
};

const THREAD_MARK = {
  userId: qualified(threadMark, threadMark.userId),
  targetKind: qualified(threadMark, threadMark.targetKind),
  targetId: qualified(threadMark, threadMark.targetId),
  scopeId: qualified(threadMark, threadMark.scopeId),
  readThrough: qualified(threadMark, threadMark.readThrough),
  markedUnread: qualified(threadMark, threadMark.markedUnread),
};

const ASKED_TABLE = alias(inboxMessage, "asked_message");

const FROM_ASKED = sql`${inboxMessage} as ${ASKED_TABLE}`;

const ASKED = chatColumnsOf(ASKED_TABLE);

const IS_ASKED = sql`${ASKED.agentId} = ${qualified(inboxItem, inboxItem.agentId)} and ${ASKED.id} = ${qualified(inboxItem, inboxItem.key)} and ${ASKED_TABLE.itemId} = ${ITEM_ID}`;

const IN_THREAD = sql<boolean>`exists (select 1 from ${FROM_ASKED} where ${IS_ASKED})`;

const OWN = {
  newAt: sql`own_mark.new_at`,
  readThrough: sql`own_mark.read_through`,
  markedUnread: sql`own_mark.marked_unread`,
};

const KEPT_FROM_FLATTENING_TO_A_JOIN = sql`limit 1`;

function ownMark(readerId: string): SQL {
  return sql`(
    select
      coalesce(${ASKED.createdAt}, ${ITEM_UPDATED_AT}) as new_at,
      coalesce(${THREAD_MARK.readThrough}, ${READ.readThrough}) as read_through,
      coalesce(${THREAD_MARK.markedUnread}, ${READ.markedUnread}, false) as marked_unread
    from (select 1) as item
    left join ${FROM_ASKED} on ${IS_ASKED}
    left join lateral (
      select ${THREAD_MARK.readThrough}, ${THREAD_MARK.markedUnread}
      from ${readState} as ${threadMark}
      where ${threadMarkIs(THREAD_MARK, {
        userId: readerId,
        agentId: ASKED.agentId,
        threadId: sql`coalesce(${ASKED.threadRoot}, ${ASKED.id})`,
      })}
      ${KEPT_FROM_FLATTENING_TO_A_JOIN}
    ) as ${threadMark} on true
    left join ${readState} on ${ASKED.id} is null
      and ${READ.userId} = ${readerId}
      and ${READ.targetKind} = ${READ_STATE_TARGET.INBOX_ITEM}
      and ${READ.targetId} = ${ITEM_ID}::text
      and ${READ.scopeId} = ''
    ${KEPT_FROM_FLATTENING_TO_A_JOIN}
  ) as own_mark`;
}

const MARKED_UNREAD = sql<boolean>`${OWN.markedUnread}`;

const UNREAD = sql<boolean>`(${OWN.markedUnread} or ${OWN.newAt} > coalesce(greatest(${OWN.readThrough}, ${ITEM_READ_THROUGH}), '-infinity'::timestamptz))`;

const READ_THROUGH = sql<Date | null>`(case when ${OWN.markedUnread} then ${OWN.readThrough} else greatest(${OWN.readThrough}, ${ITEM_READ_THROUGH}) end)`;

function unreadFor(readerId: string): SQL<boolean> {
  return sql<boolean>`(select ${UNREAD} from ${ownMark(readerId)})`;
}

function markedUnreadFor(readerId: string): SQL<boolean> {
  return sql<boolean>`(select ${MARKED_UNREAD} from ${ownMark(readerId)})`;
}

function readThroughFor(readerId: string): SQL<Date | null> {
  return sql<Date | null>`(select ${READ_THROUGH} from ${ownMark(readerId)})`;
}

function readThroughMillisFor(readerId: string): SQL<number | null> {
  return sql<number | null>`floor(extract(epoch from ${readThroughFor(readerId)}) * 1000)::float8`;
}

const OF_ITEM: ThreadMessages = (message) => eq(message.itemId, sql`${ITEM_ID}`);

function remindAtFor(readerId: string): SQL<Date | null> {
  return laterReminderOf(readerId, OF_ITEM).remindAt;
}

function remindMessageIdFor(readerId: string): SQL<string | null> {
  return laterReminderOf(readerId, OF_ITEM).messageId;
}

function remindAtMillisFor(readerId: string): SQL<number | null> {
  return laterReminderOf(readerId, OF_ITEM).remindAtMillis;
}

function setAsideFor(readerId: string): SQL<boolean> {
  return laterReminderOf(readerId, OF_ITEM).setAside;
}

type LiveReminderForResult = { remindAt: SQL; snoozedUntil: SQL };

function liveReminderFor(readerId: string): LiveReminderForResult {
  return { remindAt: remindAtFor(readerId), snoozedUntil: remindAtFor(readerId) };
}

const OWN_REMINDER = {
  remindAt: sql<Date | null>`own_reminder.remind_at`,
  messageId: sql<string | null>`own_reminder.message_id`,
  setAside: sql<boolean>`own_reminder.set_aside`,
};

function ownReminder(readerId: string): SQL {
  return sql`(${laterReminderRow(readerId, OF_ITEM)}) as own_reminder`;
}

function opensItem(person: SQL): SQL {
  const reached = queryBuilder
    .select({ one: sql`1` })
    .from(agentTable)
    .where(
      and(eq(agentTable.id, qualified(inboxItem, inboxItem.agentId)), agentReadableBy(person)),
    );

  return sql`exists (${reached})`;
}

const ADDRESSEE = sql<
  string | null
>`(select ${qualified(member, member.userId)} from ${member} where ${qualified(member, member.organizationId)} = ${qualified(inboxItem, inboxItem.organizationId)} and ${qualified(member, member.userId)} = ${qualified(inboxItem, inboxItem.addresseeId)} and ${opensItem(qualified(member, member.userId))})`;

const ASSIGNEE = sql<
  string | null
>`(select ${qualified(task, task.assigneeId)} from ${task} inner join ${member} on ${qualified(member, member.organizationId)} = ${qualified(task, task.organizationId)} and ${qualified(member, member.userId)} = ${qualified(task, task.assigneeId)} where ${qualified(task, task.id)} = ${qualified(inboxItem, inboxItem.taskId)} and ${opensItem(qualified(member, member.userId))})`;

const STARTER = sql<
  string | null
>`(select ${firstTaskReader(qualified(inboxItem, inboxItem.userId))} from ${task} where ${qualified(task, task.id)} = ${qualified(inboxItem, inboxItem.taskId)})`;

export const WAITS_ON = sql<string>`coalesce(${ADDRESSEE}, ${ASSIGNEE}, ${STARTER}, ${qualified(inboxItem, inboxItem.userId)})`;

const ADDRESSED = sql<boolean>`(${ADDRESSEE} is not null)`;

export const WAITS_ON_NAME = sql<
  string | null
>`(select "name" from ${user} where ${user.id} = ${WAITS_ON})`;

const SETTLED_AT = sql<
  number | null
>`floor(extract(epoch from coalesce(${inboxItem.settledAt}, case when ${SETTLED} then ${inboxItem.updatedAt} end)) * 1000)::float8`;

function inboxColumns(readerId: string) {
  return {
    ...INBOX_ITEM_COLUMNS,
    fromMessage: fromMessageReachedBy(readerId, threadFromMessage(readerId, ITEM_ID)),
    thread: messagesOf(THREAD_MESSAGES, readerId),
    unread: unreadFor(readerId),
    markedUnread: markedUnreadFor(readerId),
    readThrough: readThroughMillisFor(readerId),
    remindAt: remindAtMillisFor(readerId),
    remindMessageId: remindMessageIdFor(readerId),
    setAside: setAsideFor(readerId),
  };
}

const INBOX_ITEM_COLUMNS = {
  id: inboxItem.id,
  agentId: inboxItem.agentId,
  key: inboxItem.key,
  revision: inboxItem.revision,
  version: inboxItem.version,
  title: inboxItem.title,
  needsReply: inboxItem.needsReply,
  status: inboxItem.status,
  startedBy: inboxItem.userId,
  startedByName: sql<
    string | null
  >`(select "name" from ${user} where ${user.id} = ${inboxItem.userId})`,
  waitsOn: WAITS_ON,
  waitsOnName: WAITS_ON_NAME,
  addressed: ADDRESSED,
  answerKey: inboxItem.answerKey,
  answeredBy: inboxItem.answeredBy,
  answeredByName: sql<
    string | null
  >`(select "name" from ${user} where ${user.id} = ${inboxItem.answeredBy})`,
  closedReason: inboxItem.closedReason,
  closeNotice: inboxItem.closeNotice,
  closedBy: inboxItem.closedBy,
  closedByName: sql<
    string | null
  >`(select "name" from ${user} where ${user.id} = ${inboxItem.closedBy})`,
  replacedBy: REPLACED_BY,
  openAskMessageId: inboxItem.openAskMessageId,
  chatThread: CHAT_THREAD,
  postedAt: inboxItem.postedAt,
  settledAt: SETTLED_AT,
  updatedAt: inboxItem.updatedAt,
  touched: inboxItem.touched,
};

const FileRowSchema = Schema.Struct({
  attachmentId: Schema.String,
  name: Schema.String,
  mediaType: Schema.String,
  width: Schema.NullOr(Schema.Number),
  height: Schema.NullOr(Schema.Number),
  marks: Schema.optionalKey(Schema.NullOr(recordingMarksReadSchema)),
  comparison: Schema.optionalKey(Schema.NullOr(recordingComparisonSchema)),
});

const MessageRowSchema = Schema.Struct({
  id: Schema.String,
  author: Schema.Literals(Object.values(INBOX_MESSAGE_AUTHOR)),
  userId: Schema.NullOr(Schema.String),
  name: Schema.NullOr(Schema.String),
  text: Schema.String,
  files: Schema.Array(FileRowSchema),
  ask: Schema.NullOr(inboxReadAskSchema),
  answers: Schema.NullOr(inboxAnswersSchema),
  addresseeId: Schema.NullOr(Schema.String),
  addresseeName: Schema.NullOr(Schema.String),
  clientKey: Schema.NullOr(Schema.String),
  slackAuthor: Schema.optionalKey(Schema.NullOr(inboxSlackAuthorSchema)),
  ...writeViaRowFields,
  createdAt: Schema.Number,
});

type MessageRow = typeof MessageRowSchema.Type;

function storedMessage(
  row: MessageRow,
  item: InboxAskStanding,
  keysFor: string | undefined,
): InboxMessage {
  return {
    id: row.id,
    author: row.author,
    ...(row.userId === null || row.name === null
      ? undefined
      : withVia({ member: { userId: row.userId, name: row.name } }, row)),
    ...(row.slackAuthor === undefined || row.slackAuthor === null
      ? undefined
      : { slackAuthor: row.slackAuthor }),
    text: row.text,
    ...(row.files.length === 0
      ? undefined
      : { files: row.files.map((file) => inboxFileOfRow(file)) }),
    ...(row.ask === null ? undefined : { ask: standingAsk(row.ask, row.id, item) }),
    ...(row.answers === null ? undefined : { answers: row.answers }),
    ...addressedToOf(row),
    ...(keysFor === undefined || row.clientKey === null ? undefined : { clientKey: row.clientKey }),
    createdAt: row.createdAt,
  };
}

const InboxRowSchema = Schema.Struct({
  id: Schema.String,
  agentId: Schema.String,
  key: Schema.String,
  revision: Schema.Number,
  version: Schema.Number,
  title: Schema.String,
  needsReply: Schema.Boolean,
  status: Schema.Literals(Object.values(INBOX_STATUS)),
  startedBy: Schema.String,
  startedByName: Schema.NullOr(Schema.String),
  waitsOn: Schema.String,
  waitsOnName: Schema.NullOr(Schema.String),
  addressed: Schema.Boolean,
  answerKey: Schema.NullOr(Schema.String),
  answeredBy: Schema.NullOr(Schema.String),
  answeredByName: Schema.NullOr(Schema.String),
  closedReason: Schema.NullOr(Schema.String),
  closeNotice: Schema.NullOr(Schema.Literals(Object.values(CLOSE_NOTICE))),
  closedBy: Schema.NullOr(Schema.String),
  closedByName: Schema.NullOr(Schema.String),
  replacedBy: Schema.NullOr(inboxReplacementSchema),
  fromMessage: Schema.NullOr(fromMessageSchema),
  thread: Schema.Array(MessageRowSchema),
  openAskMessageId: Schema.NullOr(Schema.String),
  chatThread: Schema.NullOr(Schema.String),
  postedAt: InstantColumnSchema,
  settledAt: Schema.NullOr(Schema.Number),
  updatedAt: InstantColumnSchema,
  touched: Schema.Number,
  unread: Schema.Boolean,
  markedUnread: Schema.Boolean,
  readThrough: Schema.NullOr(Schema.Number),
  remindAt: Schema.NullOr(Schema.Number),
  remindMessageId: Schema.NullOr(Schema.String),
  setAside: Schema.Boolean,
});

type InboxRow = typeof InboxRowSchema.Type;

function storedItem(row: InboxRow, keysFor?: string): StoredInboxItem {
  const message = (each: MessageRow) => storedMessage(each, row, keysFor);

  return {
    item: {
      id: row.id,
      agentId: row.agentId,
      key: row.key,
      revision: row.revision,
      version: row.version,
      title: row.title,
      needsReply: row.needsReply,
      status: row.status,
      ...(row.startedByName === null
        ? undefined
        : { startedBy: { userId: row.startedBy, name: row.startedByName } }),
      ...(row.waitsOnName === null
        ? undefined
        : { waitsOn: { userId: row.waitsOn, name: row.waitsOnName } }),
      addressed: row.addressed,
      ...(row.answeredBy === null || row.answeredByName === null
        ? undefined
        : { answeredBy: { userId: row.answeredBy, name: row.answeredByName } }),
      ...(row.closedReason === null ? undefined : { closedReason: row.closedReason }),
      ...(row.closedBy === null || row.closedByName === null
        ? undefined
        : { closedBy: { userId: row.closedBy, name: row.closedByName } }),
      ...(row.replacedBy === null ? undefined : { replacedBy: row.replacedBy }),
      ...(row.fromMessage === null ? undefined : { fromMessage: row.fromMessage }),
      ...(row.chatThread === null ? undefined : { chatThread: row.chatThread }),
      ...(row.thread.length === 0 ? undefined : { thread: row.thread.map(message) }),
      postedAt: row.postedAt.getTime(),
      ...(row.settledAt === null ? undefined : { settledAt: row.settledAt }),
      updatedAt: row.updatedAt.getTime(),
      touched: row.touched,
      unread: row.unread,
      ...(row.markedUnread ? { markedUnread: true } : undefined),
      ...(row.readThrough === null ? undefined : { readThrough: row.readThrough }),
      ...(row.remindAt === null
        ? undefined
        : { remindAt: row.remindAt, snoozedUntil: row.remindAt }),
      ...(row.remindMessageId === null ? undefined : { remindMessageId: row.remindMessageId }),
      ...(row.setAside ? { setAside: true } : undefined),
    },
    answerKey: row.answerKey,
    closeNotice: row.closeNotice,
  };
}

const AgentKeySchema = Schema.Struct({ userId: Schema.String, agentId: Schema.String });

const AGENT_WORKSPACE_STEP = sql<string>`coalesce((select ${organization.slug} from ${organization} where ${organization.id} = ${agentTable.organizationId}), ${agentTable.organizationId})`;

const lockAgent = SqlSchema.findOneOption({
  Request: AgentKeySchema,
  Result: Schema.Struct({
    id: Schema.String,
    organizationId: Schema.String,
    workspaceStep: Schema.String,
    kind: Schema.Literals(Object.values(AGENT_KIND)),
    conversationId: Schema.String,
  }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          organizationId: agentTable.organizationId,
          workspaceStep: AGENT_WORKSPACE_STEP,
          kind: agentTable.kind,
          conversationId: agentTable.conversationId,
        })
        .from(agentTable)
        .where(
          and(eq(agentTable.id, agentId), eq(agentTable.userId, userId), agentReachableBy(userId)),
        )
        .for("update"),
    ),
});

const PostWriteSchema = Schema.Struct({
  userId: Schema.String,
  taskId: Schema.NullOr(Schema.String),
  organizationId: Schema.String,
  agentId: Schema.String,
  key: Schema.String,
  title: Schema.String,
  needsReply: Schema.Boolean,
  status: Schema.Literals(Object.values(INBOX_STATUS)),
  settledAt: Schema.NullOr(Schema.Date),
  addresseeId: Schema.NullOr(Schema.String),
  now: Schema.Date,
});

const MessageWriteSchema = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  itemId: Schema.String,
  author: Schema.Literals(Object.values(INBOX_MESSAGE_AUTHOR)),
  userId: Schema.NullOr(Schema.String),
  text: Schema.String,
  ask: Schema.NullOr(Schema.toType(inboxReadAskSchema)),
  answers: Schema.NullOr(inboxAnswersSchema),
  addresseeId: Schema.NullOr(Schema.String),
  clientKey: Schema.NullOr(Schema.String),
  slackAuthor: Schema.optionalKey(inboxSlackAuthorSchema),
  viaClientId: Schema.optionalKey(Schema.String),
  now: Schema.Date,
});

const insertMessageRow = SqlSchema.findOneOption({
  Request: MessageWriteSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ now, ...message }) =>
    Database.use((db) =>
      db
        .insert(inboxMessage)
        .values({ ...message, createdAt: now })
        .onConflictDoNothing()
        .returning({ id: inboxMessage.id }),
    ),
});

const keepLastWriter = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, memberWroteLast: Schema.Boolean }),
  execute: ({ itemId, memberWroteLast }) =>
    Database.use((db) =>
      db.update(inboxItem).set({ memberWroteLast }).where(eq(inboxItem.id, itemId)),
    ),
});

const rereadLastWriter = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String }),
  execute: ({ itemId }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({
          memberWroteLast: sql`coalesce((select ${inboxMessage.author} = ${INBOX_MESSAGE_AUTHOR.MEMBER} from ${inboxMessage} where ${inboxMessage.itemId} = ${itemId} order by ${inboxMessage.createdAt} desc, ${inboxMessage.id} desc limit 1), false)`,
          touched: TOUCHED,
        })
        .where(eq(inboxItem.id, itemId)),
    ),
});

const viaOfMember = (message: typeof MessageWriteSchema.Type) =>
  message.author !== INBOX_MESSAGE_AUTHOR.MEMBER ||
  message.userId === null ||
  message.slackAuthor !== undefined
    ? Effect.succeed(message)
    : Effect.map(viaClientOf(message.userId), (viaClientId) =>
        viaClientId === undefined ? message : { ...message, viaClientId },
      );

function insertMessage(
  message: typeof MessageWriteSchema.Type,
): InboxStoreEffect<Option.Option<{ readonly id: string }>> {
  return Effect.tap(Effect.flatMap(viaOfMember(message), insertMessageRow), (written) =>
    Option.isNone(written)
      ? Effect.void
      : keepLastWriter({
          itemId: message.itemId,
          memberWroteLast: message.author === INBOX_MESSAGE_AUTHOR.MEMBER,
        }),
  );
}

const MessageFileWriteSchema = Schema.Struct({
  userId: Schema.String,
  taskId: Schema.NullOr(Schema.String),
  organizationId: Schema.String,
  itemId: Schema.String,
  name: Schema.String,
  position: Schema.Number,
  contentType: inboxFileTypeSchema,
  stored: StoredAttachmentSchema,
  width: Schema.NullOr(Schema.Int),
  height: Schema.NullOr(Schema.Int),
  now: Schema.Date,
  messageId: Schema.String,
  marks: Schema.optionalKey(recordingMarksSchema),
  comparison: Schema.optionalKey(recordingComparisonSchema),
});

function pictureSizeOf(bytes: Uint8Array) {
  const type = sniffImageType(bytes);
  const size = type === undefined ? undefined : imageDimensions(bytes, type);

  return { width: size?.width ?? null, height: size?.height ?? null };
}

const insertMessageFiles = SqlSchema.void({
  Request: Schema.Array(MessageFileWriteSchema),
  execute: (files) =>
    Database.use((db) =>
      db.insert(attachment).values(
        files.map(({ now, itemId, messageId, stored, marks, comparison, ...file }) => ({
          ...file,
          ...storedAttachmentColumns(stored),
          marks: marks !== undefined && marks.length > 0 ? marks : null,
          comparison: comparison ?? null,
          inboxItemId: itemId,
          inboxMessageId: messageId,
          kind: INBOX_ATTACHMENT_KIND.MESSAGE,
          createdAt: now,
        })),
      ),
    ),
});

export function sampleOf(file: FileContent): Uint8Array {
  return "landed" in file ? file.landed.sample : file.bytes;
}

export function storedOf(
  file: { readonly contentType: string } & FileContent,
): Effect.Effect<StoredAttachment, BlobStoreFailure, AttachmentUploads> {
  if ("landed" in file) return Effect.succeed(file.stored);

  if (file.stored !== undefined) return Effect.succeed(file.stored);
  const copyType = phoneCopyType(file.contentType);

  const phone =
    file.mp4Bytes === undefined || copyType === undefined
      ? undefined
      : { bytes: file.mp4Bytes, contentType: copyType };

  return putAttachment(file.bytes, file.contentType, phone);
}

function messageFileOf(
  file: MessageFileToKeep,
): Effect.Effect<MessageFile, BlobStoreFailure, AttachmentUploads> {
  return Effect.map(storedOf(file), (stored) => ({
    name: file.name,
    contentType: file.contentType,
    stored,
    ...pictureSizeOf(sampleOf(file)),
    ...(file.marks === undefined || file.marks.length === 0 ? undefined : { marks: file.marks }),
  }));
}

function memberFilesOf(
  files: readonly AgentAttachment[],
): Effect.Effect<readonly MessageFile[], BlobStoreFailure, AttachmentUploads> {
  return Effect.forEach(files, (file) =>
    messageFileOf({ name: file.name, contentType: file.mediaType, bytes: bytesOf(file) }),
  );
}

function writeMessageFiles(
  files: readonly (typeof MessageFileWriteSchema.Type)[],
): InboxStoreEffect<void> {
  return files.length === 0 ? Effect.void : insertMessageFiles(files);
}

const AskStandingSchema = Schema.Struct({
  status: Schema.Literals(Object.values(INBOX_ASK_STATUS)),
  withdrawnReason: Schema.NullOr(Schema.String),
  withdrawnAt: Schema.NullOr(Schema.Number),
  withdrawnBy: Schema.optionalKey(Schema.NullOr(Schema.String)),
  withdrawnNote: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ id: Schema.String, chatId: Schema.String })),
  ),
});

function askStanding({
  status,
  withdrawnReason,
  withdrawnAt,
  withdrawnBy = null,
  withdrawnNote = null,
}: typeof AskStandingSchema.Type): SQL {
  const note =
    withdrawnNote === null
      ? sql`null::jsonb`
      : sql`jsonb_build_object('id', ${withdrawnNote.id}::text, 'chatId', ${withdrawnNote.chatId}::text)`;

  const standing = sql`jsonb_strip_nulls(jsonb_build_object('status', ${status}::text, 'withdrawnReason', ${withdrawnReason}::text, 'withdrawnAt', ${withdrawnAt}::bigint, 'withdrawnBy', ${withdrawnBy}::text, 'withdrawnNote', ${note}))`;

  return sql`(${inboxMessage.ask} - 'withdrawnAt' - 'withdrawnBy' - 'withdrawnNote') || ${standing}`;
}

const ASK_STATUS = sql<string>`${inboxMessage.ask} ->> 'status'`;

const ASK_KEPT_OPEN = sql`${ASK_STATUS} = ${INBOX_ASK_STATUS.OPEN}`;

function askMovesTo(to: InboxAskStatus, from?: readonly InboxAskStatus[]): SQL {
  return inArray(ASK_STATUS, statusesMovingTo(INBOX_ASK_STATUS_MOVES, to, from));
}

function itemMovesTo(to: InboxStatus, from?: readonly InboxStatus[]): SQL {
  return inArray(inboxItem.status, statusesMovingTo(INBOX_STATUS_MOVES, to, from));
}

const settleOpenAsks = SqlSchema.findAll({
  Request: Schema.Struct({
    ...AskStandingSchema.fields,
    itemId: Schema.String,
    except: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ itemId, except, ...standing }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({ ask: askStanding(standing) })
        .where(
          and(
            eq(inboxMessage.itemId, itemId),
            askMovesTo(standing.status, [INBOX_ASK_STATUS.OPEN]),
            except === null ? undefined : ne(inboxMessage.id, except),
          ),
        )
        .returning({ id: inboxMessage.id }),
    ),
});

const standAsk = SqlSchema.findAll({
  Request: Schema.Struct({ ...AskStandingSchema.fields, messageId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ messageId, ...standing }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({ ask: askStanding(standing) })
        .where(
          and(
            eq(inboxMessage.id, messageId),
            isNotNull(inboxMessage.ask),
            askMovesTo(standing.status),
          ),
        )
        .returning({ id: inboxMessage.id }),
    ),
});

const askOnChatRow = SqlSchema.findOneOption({
  Request: Schema.Struct({
    agentId: Schema.String,
    chatId: Schema.String,
    itemId: Schema.String,
    text: Schema.String,
    ask: Schema.NullOr(Schema.toType(inboxReadAskSchema)),
    addresseeId: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, chatId, itemId, text, ask, addresseeId }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({ itemId, itemText: text, ask, addresseeId })
        .where(
          and(
            eq(inboxMessage.agentId, agentId),
            eq(inboxMessage.chatId, chatId),
            isNull(inboxMessage.itemId),
          ),
        )
        .returning({ id: inboxMessage.id }),
    ),
});

const holdAsk = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, messageId: Schema.NullOr(Schema.String) }),
  execute: ({ itemId, messageId }) =>
    Database.use((db) =>
      db.update(inboxItem).set({ openAskMessageId: messageId }).where(eq(inboxItem.id, itemId)),
    ),
});

const findOpenAsk = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, itemId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, ask: inboxReadAskSchema }),
  execute: ({ db, itemId }) =>
    db
      .selectInboxItems(
        { id: inboxMessage.id, ask: inboxMessage.ask },
        and(eq(inboxItem.id, itemId), eq(inboxItem.status, INBOX_STATUS.OPEN), ASK_KEPT_OPEN),
      )
      .innerJoin(inboxMessage, eq(inboxItem.openAskMessageId, inboxMessage.id)),
});

const findOpenSetupAsks = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    key: Schema.String,
    workspaceId: Schema.NullOr(Schema.String),
    agentId: Schema.NullOr(Schema.String),
    subject: Schema.NullOr(Schema.String),
    to: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({
    itemId: Schema.String,
    askId: Schema.String,
    subject: Schema.NullOr(Schema.String),
    proposedUrl: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, key, workspaceId, agentId, subject, to }) =>
    Database.use((db) =>
      db
        .select({
          itemId: inboxItem.id,
          askId: inboxMessage.id,
          subject: sql<string | null>`${inboxMessage.ask} ->> 'subject'`,
          proposedUrl: sql<string | null>`${inboxMessage.ask} -> 'proposal' ->> 'url'`,
        })
        .from(inboxItem)
        .innerJoin(inboxMessage, eq(inboxMessage.id, inboxItem.openAskMessageId))
        .where(
          and(
            sql`${WAITS_ON} = ${userId}`,
            eq(inboxItem.status, INBOX_STATUS.OPEN),
            ASK_KEPT_OPEN,
            sql`${inboxMessage.ask} ->> 'type' = ${INBOX_ASK.SETUP}`,
            sql`${inboxMessage.ask} ->> 'key' = ${key}`,
            workspaceId === null ? undefined : eq(inboxItem.organizationId, workspaceId),
            agentId === null ? undefined : eq(inboxItem.agentId, agentId),
            subject === null ? undefined : sql`${inboxMessage.ask} ->> 'subject' = ${subject}`,
            to === null ? undefined : sql`${inboxMessage.ask} -> 'change' ->> 'to' = ${to}`,
          ),
        ),
    ),
});

export type OpenSetupAsk = Effect.Success<ReturnType<typeof findOpenSetupAsks>>[number];

export function readOpenSetupAsks(
  userId: string,
  key: string,
  workspaceId: string | null,
  agentId: string | null = null,
  subject: string | null = null,
  to: string | null = null,
): InboxStoreEffect<readonly OpenSetupAsk[]> {
  return findOpenSetupAsks({ userId, key, workspaceId, agentId, subject, to });
}

const findAnsweringMessage = SqlSchema.findOneOption({
  Request: Schema.Struct({ itemId: Schema.String, clientKey: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, answers: inboxAnswersSchema }),
  execute: ({ itemId, clientKey }) =>
    Database.use((db) =>
      db
        .select({ id: inboxMessage.id, answers: inboxMessage.answers })
        .from(inboxMessage)
        .where(
          and(
            eq(inboxMessage.itemId, itemId),
            eq(inboxMessage.clientKey, clientKey),
            isNotNull(inboxMessage.answers),
          ),
        ),
    ),
});

const touchItem = SqlSchema.findOneOption({
  Request: Schema.Struct({ itemId: Schema.String, now: Schema.Date }),
  Result: Schema.Struct({ txid: Schema.String }),
  execute: ({ itemId, now }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({
          settledAt: sql`case when ${SETTLED} then coalesce(${inboxItem.settledAt}, ${inboxItem.updatedAt}) end`,
          updatedAt: now,
          touched: TOUCHED,
        })
        .where(eq(inboxItem.id, itemId))
        .returning({ txid: CURRENT_TXID }),
    ),
});

const deleteMessageRow = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, clientKey: Schema.String }),
  execute: ({ itemId, clientKey }) =>
    Database.use((db) =>
      db
        .delete(inboxMessage)
        .where(and(eq(inboxMessage.itemId, itemId), eq(inboxMessage.clientKey, clientKey))),
    ),
});

function deleteMessage(target: {
  readonly itemId: string;
  readonly clientKey: string;
}): InboxStoreEffect<void> {
  return Effect.andThen(
    Effect.andThen(
      deleteThreadMessageQuotes(target),
      deletingAttachments(
        deletingCommentThreads(threadsOnInboxMessage(target), deleteMessageRow(target)),
      ),
    ),
    rereadLastWriter({ itemId: target.itemId }),
  );
}

const AttachmentAskSchema = Schema.Struct({
  db: MemberDatabaseSchema,
  itemId: Schema.String,
  attachmentId: Schema.String,
});

function attachmentQuery(
  { db, itemId, attachmentId }: typeof AttachmentAskSchema.Type,
  playable: PlayableVideoType,
) {
  return db
    .selectInboxItems(servedColumns(playable), eq(attachment.id, attachmentId))
    .innerJoin(
      attachment,
      and(eq(attachment.inboxItemId, inboxItem.id), eq(attachment.inboxItemId, itemId)),
    );
}

const findAttachment = SqlSchema.findOneOption({
  Request: AttachmentAskSchema,
  Result: Schema.Struct({ contentType: inboxFileTypeSchema, ...attachmentBodyFields }),
  execute: (ask) => attachmentQuery(ask, PLAYABLE_VIDEO_TYPE.WEBM),
});

const findServedAttachment = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...AttachmentAskSchema.fields, playable: playableVideoTypeSchema }),
  Result: Schema.Struct({
    contentType: Schema.Union([inboxFileTypeSchema, Schema.Literal(MP4_TYPE)]),
    ...attachmentBodyFields,
  }),
  execute: ({ playable, ...ask }) => attachmentQuery(ask, playable),
});

const findWordlessClose = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, key: Schema.String }),
  Result: Schema.Struct({ itemId: Schema.String, clientKey: Schema.String }),
  execute: ({ agentId, key }) =>
    Database.use((db) =>
      db
        .select({ itemId: inboxItem.id, clientKey: sql<string>`${inboxMessage.clientKey}` })
        .from(inboxItem)
        .innerJoin(
          inboxMessage,
          and(
            eq(inboxMessage.itemId, inboxItem.id),
            eq(inboxMessage.clientKey, inboxItem.answerKey),
          ),
        )
        .where(
          and(eq(inboxItem.agentId, agentId), eq(inboxItem.key, key), wordlessNote(inboxMessage)),
        ),
    ),
});

function dropWordlessClose(agentId: string, key: string): InboxStoreEffect<void> {
  return Effect.flatMap(findWordlessClose({ agentId, key }), (found) =>
    Option.isSome(found) ? deleteMessageRow(found.value) : Effect.void,
  );
}

const upsertItem = SqlSchema.findOne({
  Request: PostWriteSchema,
  Result: Schema.Struct({ id: Schema.String, revision: Schema.Number }),
  execute: (write) => {
    const posted = {
      version: INBOX_WIRE_VERSION,
      title: write.title,
      needsReply: write.needsReply,
      status: write.status,
      answerKey: null,
      answeredBy: null,
      closedReason: null,
      closedBy: null,
      settledAt: write.settledAt,
      updatedAt: write.now,
      openAskMessageId: null,
      addresseeId: write.addresseeId,
    };

    return Database.use((db) =>
      db
        .insert(inboxItem)
        .values({
          userId: write.userId,
          taskId: write.taskId,
          organizationId: write.organizationId,
          agentId: write.agentId,
          key: write.key,
          revision: 1,
          postedAt: write.now,
          ...posted,
        })
        .onConflictDoUpdate({
          target: [inboxItem.agentId, inboxItem.key],
          set: { ...posted, revision: sql`${inboxItem.revision} + 1`, touched: TOUCHED },
          setWhere: itemMovesTo(write.status),
        })
        .returning({ id: inboxItem.id, revision: inboxItem.revision }),
    );
  },
});

const closeItem = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...AgentKeySchema.fields,
    key: Schema.String,
    reason: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, key, reason, now }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({
          ...settlementColumns({
            status: INBOX_STATUS.CLOSED,
            answerKey: null,
            closedBy: null,
            closedReason: reason,
            settledAt: now,
          }),
          revision: sql`${inboxItem.revision} + 1`,
          readThrough: sql`greatest(${inboxItem.readThrough}, ${now.toISOString()}::timestamptz)`,
          touched: TOUCHED,
        })
        .where(
          and(
            eq(inboxItem.userId, userId),
            eq(inboxItem.agentId, agentId),
            eq(inboxItem.key, key),
            ASKING,
            itemMovesTo(INBOX_STATUS.CLOSED),
          ),
        )
        .returning({ id: inboxItem.id }),
    ),
});

const CHAT_NAMED_TABLE = alias(inboxMessage, "chat_named_message");

const CHAT_NAMED = chatColumnsOf(CHAT_NAMED_TABLE);
const CHAT_SIBLING_TABLE = alias(inboxMessage, "chat_sibling_message");

const CHAT_SIBLING = chatColumnsOf(CHAT_SIBLING_TABLE);

function chatThreadOf(message: { readonly threadRoot: SQL; readonly id: SQL }): SQL {
  return sql`coalesce(${message.threadRoot}, ${message.id})`;
}

function chatThreadIds(agentId: string, messageId: string) {
  return queryBuilder
    .select({ id: CHAT_SIBLING.id })
    .from(CHAT_SIBLING_TABLE)
    .innerJoin(
      CHAT_NAMED_TABLE,
      and(
        eq(CHAT_NAMED.agentId, CHAT_SIBLING.agentId),
        sql`${chatThreadOf(CHAT_NAMED)} = ${chatThreadOf(CHAT_SIBLING)}`,
      ),
    )
    .where(and(eq(CHAT_NAMED.agentId, agentId), eq(CHAT_NAMED.id, messageId)));
}

const findOpenAsksInThread = SqlSchema.findAll({
  Request: Schema.Struct({ ...AgentKeySchema.fields, key: Schema.String }),
  Result: Schema.Struct({ key: Schema.String, title: Schema.String, text: Schema.String }),
  execute: ({ userId, agentId, key }) =>
    Database.use((db) =>
      db
        .select({
          key: inboxItem.key,
          title: inboxItem.title,
          text: sql<string>`coalesce(${inboxMessage.itemText}, ${inboxMessage.text})`,
        })
        .from(inboxItem)
        .innerJoin(inboxMessage, eq(inboxMessage.id, inboxItem.openAskMessageId))
        .where(
          and(
            eq(inboxItem.userId, userId),
            eq(inboxItem.agentId, agentId),
            eq(inboxItem.status, INBOX_STATUS.OPEN),
            or(eq(inboxItem.key, key), inArray(inboxItem.key, chatThreadIds(agentId, key))),
          ),
        )
        .orderBy(inboxItem.key),
    ),
});

const findAskRepliedTo = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...AgentKeySchema.fields,
    threadRoot: Schema.String,
    clientKey: Schema.String,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, threadRoot, clientKey }) => {
    const answeredByIt = sql`${inboxItem.answerKey} is not distinct from ${clientKey}`;

    const sentBefore = queryBuilder
      .select({ id: CHAT_SIBLING.id })
      .from(CHAT_SIBLING_TABLE)
      .where(and(eq(CHAT_SIBLING.agentId, agentId), eq(CHAT_SIBLING_TABLE.clientKey, clientKey)));

    return Database.use((db) =>
      db
        .select({ id: inboxItem.id })
        .from(inboxItem)
        .where(
          and(
            eq(inboxItem.userId, userId),
            eq(inboxItem.agentId, agentId),
            inArray(inboxItem.key, chatThreadIds(agentId, threadRoot)),
            or(
              answeredByIt,
              and(
                eq(inboxItem.status, INBOX_STATUS.OPEN),
                isNotNull(inboxItem.openAskMessageId),
                notExists(sentBefore),
              ),
            ),
          ),
        )
        .orderBy(desc(answeredByIt), desc(inboxItem.postedAt))
        .limit(1),
    );
  },
});

const closeThreadAsks = SqlSchema.findAll({
  Request: Schema.Struct({ ...AgentKeySchema.fields, messageId: Schema.String, now: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String, key: Schema.String }),
  execute: ({ userId, agentId, messageId, now }) =>
    Database.use((db) => {
      const siblings = chatThreadIds(agentId, messageId);

      return db
        .update(inboxItem)
        .set({
          ...settlementColumns({
            status: INBOX_STATUS.CLOSED,
            answerKey: null,
            closedBy: null,
            closedReason: REPLACED_IN_THREAD,
            settledAt: now,
          }),
          revision: sql`${inboxItem.revision} + 1`,
          readThrough: sql`greatest(${inboxItem.readThrough}, ${now.toISOString()}::timestamptz)`,
          touched: TOUCHED,
        })
        .where(
          and(
            eq(inboxItem.userId, userId),
            eq(inboxItem.agentId, agentId),
            inArray(inboxItem.key, siblings),
            ne(inboxItem.key, messageId),
            ASKING,
            itemMovesTo(INBOX_STATUS.CLOSED),
          ),
        )
        .returning({ id: inboxItem.id, key: inboxItem.key });
    }),
});

const findAgentItemOfKey = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...AgentKeySchema.fields, key: Schema.String }),
  Result: InboxRowSchema,
  execute: ({ userId, agentId, key }) =>
    Database.use((db) =>
      db
        .select(inboxColumns(userId))
        .from(inboxItem)
        .where(
          and(eq(inboxItem.userId, userId), eq(inboxItem.agentId, agentId), eq(inboxItem.key, key)),
        ),
    ),
});

const INBOX_SCOPE = {
  TASK: "plan",
  AGENT: "agent",
  AGENT_OF_WORKSPACE: "agent-of-workspace",
  WORKSPACE: "workspace",
} as const;

const ScopeSchema = Schema.Struct({
  db: MemberDatabaseSchema,
  scope: Schema.Literals(Object.values(INBOX_SCOPE)),
  id: Schema.String,
  workspaceId: Schema.optionalKey(Schema.String),
  viewer: Schema.optionalKey(Viewer.cases.Agent),
});

type InboxScope = typeof ScopeSchema.Type;

function selectScoped<F extends SelectedFields>(
  store: DatabaseClient,
  scope: InboxScope,
  fields: F,
  where: SQL,
) {
  const { id, viewer } = scope;
  const db = viewer === undefined ? scope.db : scopedDb(store).for(viewer);

  const within = and(
    where,
    scope.workspaceId === undefined ? undefined : eq(inboxItem.organizationId, scope.workspaceId),
  );

  switch (scope.scope) {
    case INBOX_SCOPE.TASK:
      return db.selectInboxItems(fields, and(eq(inboxItem.taskId, id), within));
    case INBOX_SCOPE.AGENT_OF_WORKSPACE:
      return db.selectInboxItems(fields, and(eq(inboxItem.agentId, id), within));
    case INBOX_SCOPE.WORKSPACE:
      return db.selectInboxItems(fields, and(eq(inboxItem.organizationId, id), within));
    case INBOX_SCOPE.AGENT:
      return store
        .select(fields)
        .from(inboxItem)
        .where(and(eq(inboxItem.agentId, id), eq(inboxItem.userId, scope.db.userId), within));
  }
}

const LATEST_FIRST = [desc(inboxItem.updatedAt), desc(inboxItem.id)] as const;

const findOpenItems = SqlSchema.findAll({
  Request: ScopeSchema,
  Result: InboxRowSchema,
  execute: (scope) =>
    Database.use((store) =>
      selectScoped(
        store,
        scope,
        inboxColumns(scope.db.userId),
        eq(inboxItem.status, INBOX_STATUS.OPEN),
      ).orderBy(...LATEST_FIRST),
    ),
});

const findItemsOfKeys = SqlSchema.findAll({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentId: Schema.String,
    keys: Schema.Array(Schema.String),
  }),
  Result: InboxRowSchema,
  execute: ({ db, agentId, keys }) =>
    db
      .selectInboxItems(
        inboxColumns(db.userId),
        and(eq(inboxItem.agentId, agentId), inArray(inboxItem.key, [...keys])),
      )
      .orderBy(...LATEST_FIRST),
});

const SettledStatusSchema = Schema.Literals([INBOX_STATUS.ANSWERED, INBOX_STATUS.CLOSED]);

const findSettledItems = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ScopeSchema.fields,
    limit: Schema.Number,
    status: Schema.optionalKey(SettledStatusSchema),
  }),
  Result: InboxRowSchema,
  execute: ({ limit, status, ...scope }) =>
    Database.use((store) =>
      selectScoped(
        store,
        scope,
        inboxColumns(scope.db.userId),
        status === undefined
          ? ne(inboxItem.status, INBOX_STATUS.OPEN)
          : eq(inboxItem.status, status),
      )
        .orderBy(...LATEST_FIRST)
        .limit(limit),
    ),
});

const StampRowSchema = Schema.Struct({
  id: Schema.String,
  revision: Schema.Number,
  status: Schema.Literals(Object.values(INBOX_STATUS)),
  updatedAt: InstantColumnSchema,
  touched: Schema.Number,
  unread: Schema.Boolean,
  waitsOn: Schema.String,
});

function stampColumns(readerId: string) {
  return {
    id: inboxItem.id,
    revision: inboxItem.revision,
    status: inboxItem.status,
    updatedAt: inboxItem.updatedAt,
    touched: inboxItem.touched,
    unread: unreadFor(readerId),
    waitsOn: WAITS_ON,
  };
}

const findOpenStamps = SqlSchema.findAll({
  Request: ScopeSchema,
  Result: StampRowSchema,
  execute: (scope) =>
    Database.use((store) =>
      selectScoped(
        store,
        scope,
        stampColumns(scope.db.userId),
        eq(inboxItem.status, INBOX_STATUS.OPEN),
      ).orderBy(...LATEST_FIRST),
    ),
});

const findSettledStamps = SqlSchema.findAll({
  Request: Schema.Struct({ ...ScopeSchema.fields, limit: Schema.Number }),
  Result: StampRowSchema,
  execute: ({ limit, ...scope }) =>
    Database.use((store) =>
      selectScoped(
        store,
        scope,
        stampColumns(scope.db.userId),
        ne(inboxItem.status, INBOX_STATUS.OPEN),
      )
        .orderBy(...LATEST_FIRST)
        .limit(limit),
    ),
});

function waitingFor(userId: string) {
  return and(ASKING, not(AGENTS_TURN), not(setAsideFor(userId)));
}

function toDoCount(userId: string): SQL<number> {
  return sql<number>`(count(*) filter (where ${waitingOnReader(userId)}))::int`;
}

function unreadSettledFor(userId: string) {
  const addresseeLeft = notExists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(
        and(
          eq(member.organizationId, inboxItem.organizationId),
          eq(member.userId, inboxItem.addresseeId),
        ),
      ),
  );

  const assigneeLeft = notExists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(
        and(eq(member.organizationId, task.organizationId), eq(member.userId, task.assigneeId)),
      ),
  );

  const derived = or(
    and(eq(inboxItem.userId, userId), or(isNull(task.assigneeId), assigneeLeft)),
    eq(task.assigneeId, userId),
  );

  return and(
    or(
      eq(inboxItem.addresseeId, userId),
      and(or(isNull(inboxItem.addresseeId), addresseeLeft), derived),
    ),
    ne(inboxItem.status, INBOX_STATUS.OPEN),
    unreadFor(userId),
  );
}

const AccountRequestSchema = Schema.Struct({ db: MemberDatabaseSchema });

const WaitingRowSchema = Schema.Struct({
  id: Schema.String,
  taskId: Schema.String,
  agentId: Schema.String,
  agentTitle: Schema.NullOr(Schema.String),
  agentModel: Schema.String,
  startedBy: Schema.String,
  waitsOn: Schema.String,
  title: Schema.String,
  revision: Schema.Number,
  status: Schema.Literals(Object.values(INBOX_STATUS)),
  postedAt: InstantColumnSchema,
  updatedAt: InstantColumnSchema,
  touched: Schema.Number,
  unread: Schema.Boolean,
  asking: Schema.Boolean,
  remindAt: Schema.NullOr(Schema.Number),
});

const findWaitingItems = SqlSchema.findAll({
  Request: AccountRequestSchema,
  Result: WaitingRowSchema,
  execute: ({ db }) =>
    db
      .selectInboxItems(
        {
          id: inboxItem.id,
          taskId: inboxItem.taskId,
          agentId: inboxItem.agentId,
          agentTitle: agentTable.title,
          agentModel: agentTable.model,
          startedBy: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`,
          waitsOn: WAITS_ON,
          title: inboxItem.title,
          revision: inboxItem.revision,
          status: inboxItem.status,
          postedAt: inboxItem.postedAt,
          updatedAt: inboxItem.updatedAt,
          touched: inboxItem.touched,
          unread: unreadFor(db.userId),
          asking: ASKING,
          remindAt: remindAtMillisFor(db.userId),
        },
        and(isNotNull(inboxItem.taskId), waitingFor(db.userId)),
      )
      .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId))
      .orderBy(...LATEST_FIRST),
});

const OpenAskRowSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  taskId: Schema.NullOr(Schema.String),
  taskName: Schema.NullOr(Schema.String),
  agentId: Schema.String,
  agentName: Schema.String,
  waitsOn: Schema.String,
  waitsOnName: Schema.NullOr(Schema.String),
  postedAt: InstantColumnSchema,
  updatedAt: InstantColumnSchema,
  ask: Schema.NullOr(inboxReadAskSchema),
  pullRequests: Schema.Array(
    Schema.Struct({
      repository: Schema.String,
      number: Schema.Number,
      state: Schema.String,
      title: Schema.NullOr(Schema.String),
    }),
  ),
  blocks: Schema.Array(Schema.Struct({ taskId: Schema.String, name: Schema.String })),
});

export type OpenAskRow = typeof OpenAskRowSchema.Type;

const OPEN_ASK = sql`(select ${qualified(inboxMessage, inboxMessage.ask)} from ${inboxMessage} where ${qualified(inboxMessage, inboxMessage.id)} = ${qualified(inboxItem, inboxItem.openAskMessageId)})`;

const ITEM_PULL_REQUESTS = sql`(select coalesce(jsonb_agg(jsonb_build_object('repository', ${qualified(agentPullRequest, agentPullRequest.repository)}, 'number', ${qualified(agentPullRequest, agentPullRequest.number)}, 'state', ${qualified(agentPullRequest, agentPullRequest.state)}, 'title', ${qualified(agentPullRequest, agentPullRequest.pullRequest)} ->> 'title') order by ${qualified(agentPullRequest, agentPullRequest.number)}), '[]'::jsonb) from ${agentPullRequest} where ${qualified(agentPullRequest, agentPullRequest.agentId)} = ${qualified(inboxItem, inboxItem.agentId)})`;

function itemBlocks(db: MemberDatabase): SQL {
  const blocked = db
    .selectTasks(
      {
        blocks: sql`coalesce(jsonb_agg(jsonb_build_object('taskId', ${qualified(task, task.id)}, 'name', ${qualified(task, task.name)}) order by ${qualified(task, task.name)}), '[]'::jsonb)`,
      },
      notInArray(task.status, [TASK_STATUS.DONE, TASK_STATUS.CANCELED]),
    )
    .innerJoin(
      taskBlock,
      and(eq(taskBlock.blockedTaskId, task.id), eq(taskBlock.blockerTaskId, inboxItem.taskId)),
    );

  return sql`(${blocked})`;
}

const findMemberOpenAsks = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, workspaceId: Schema.String }),
  Result: OpenAskRowSchema,
  execute: ({ db, workspaceId }) =>
    db
      .selectInboxItems(
        {
          id: inboxItem.id,
          title: inboxItem.title,
          taskId: inboxItem.taskId,
          taskName: task.name,
          agentId: inboxItem.agentId,
          agentName: AGENT_SHOWN_NAME,
          waitsOn: WAITS_ON,
          waitsOnName: WAITS_ON_NAME,
          postedAt: inboxItem.postedAt,
          updatedAt: inboxItem.updatedAt,
          ask: OPEN_ASK,
          pullRequests: ITEM_PULL_REQUESTS,
          blocks: itemBlocks(db),
        },
        and(eq(inboxItem.organizationId, workspaceId), waitingFor(db.userId)),
      )
      .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId))
      .leftJoin(task, eq(task.id, inboxItem.taskId))
      .orderBy(asc(inboxItem.postedAt), asc(inboxItem.id)),
});

export function memberOpenAsks(
  db: MemberDatabase,
  workspaceId: string,
): InboxStoreEffect<readonly OpenAskRow[]> {
  return findMemberOpenAsks({ db, workspaceId });
}

const findThreadAgentNames = SqlSchema.findAll({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    workspaceId: Schema.String,
    agentIds: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ agentId: Schema.String, name: Schema.String }),
  execute: ({ db, workspaceId, agentIds }) =>
    db
      .selectInboxItems(
        { agentId: agentTable.id, name: AGENT_SHOWN_NAME },
        and(eq(inboxItem.organizationId, workspaceId), inArray(inboxItem.agentId, [...agentIds])),
      )
      .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId))
      .groupBy(agentTable.id),
});

export function inboxThreadAgentNames(
  db: MemberDatabase,
  workspaceId: string,
  agentIds: readonly string[],
): InboxStoreEffect<ReadonlyMap<string, string>> {
  if (agentIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findThreadAgentNames({ db, workspaceId, agentIds: [...new Set(agentIds)] }),
    (rows) => new Map(rows.map(({ agentId, name }) => [agentId, name])),
  );
}

const findWaitingStamps = SqlSchema.findAll({
  Request: AccountRequestSchema,
  Result: StampRowSchema,
  execute: ({ db }) =>
    db
      .selectInboxItems(
        stampColumns(db.userId),
        or(and(isNotNull(inboxItem.taskId), waitingFor(db.userId)), unreadSettledFor(db.userId)),
      )
      .leftJoin(task, eq(task.id, inboxItem.taskId))
      .orderBy(...LATEST_FIRST),
});

const TaskItemsRowSchema = Schema.Struct({
  taskId: Schema.String,
  items: Schema.Number,
  toDo: Schema.Number,
  updatedAt: InstantColumnSchema,
});

const LATEST_ITEM = max(inboxItem.updatedAt);

const findTasksWithItems = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema }),
  Result: TaskItemsRowSchema,
  execute: ({ db }) =>
    db
      .selectInboxItems(
        {
          taskId: inboxItem.taskId,
          items: count(),
          toDo: toDoCount(db.userId),
          updatedAt: LATEST_ITEM,
        },
        isNotNull(inboxItem.taskId),
      )
      .groupBy(inboxItem.taskId)
      .orderBy(desc(LATEST_ITEM), desc(inboxItem.taskId)),
});

export function accountInboxTaskIds(reached: SQL): SQL {
  return queryBuilder
    .select({ taskId: inboxItem.taskId })
    .from(inboxItem)
    .where(and(isNotNull(inboxItem.taskId), reached))
    .getSQL();
}

export function accountInboxLiveStatements(userId: string, reached: SQL) {
  const { parts } = ACCOUNT_INBOX_READ;

  const items = liveRowsStatement(
    parts.items,
    {
      ordered: false,
      columns: {
        id: inboxItem.id,
        taskId: sql<string | null>`${inboxItem.taskId}`,
        agentId: inboxItem.agentId,
        agentTitle: agentTable.title,
        agentModel: agentTable.model,
        startedBy: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`,
        waitsOn: WAITS_ON,
        title: inboxItem.title,
        revision: inboxItem.revision,
        touched: inboxItem.touched,
        unread: unreadFor(userId),
        asking: ASKING,
      },
      instants: {
        postedAt: inboxItem.postedAt,
        updatedAt: inboxItem.updatedAt,
        ...liveReminderFor(userId),
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxItem)
        .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId))
        .where(and(reached, waitingFor(userId))),
  );

  const taskless = liveRowsStatement(
    parts.taskless,
    {
      ordered: false,
      columns: {
        id: inboxItem.id,
        agentId: inboxItem.agentId,
        agentTitle: agentTable.title,
        agentModel: agentTable.model,
        startedBy: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`,
        waitsOn: WAITS_ON,
        automationId: outerJoined(automation.id),
        automationName: outerJoined(automation.name),
        repository: AGENT_HOME_REPOSITORY,
        workspaceId: sql<string | null>`${agentTable.organizationId}`,
        title: inboxItem.title,
        revision: inboxItem.revision,
        touched: inboxItem.touched,
        unread: unreadFor(userId),
        asking: ASKING,
      },
      instants: {
        postedAt: inboxItem.postedAt,
        updatedAt: inboxItem.updatedAt,
        ...liveReminderFor(userId),
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxItem)
        .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId))
        .leftJoin(automation, eq(automation.id, agentTable.automationId))
        .where(sql`false`),
  );

  const tasks = liveRowsStatement(
    parts.tasks,
    {
      ordered: false,
      columns: {
        taskId: columnAs<string>(inboxItem.taskId),
        items: LIVE_COUNT,
        toDo: toDoCount(userId),
      },
      instants: { updatedAt: sql<Date>`max(${inboxItem.updatedAt})` },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxItem)
        .where(and(isNotNull(inboxItem.taskId), reached))
        .groupBy(inboxItem.taskId),
  );

  const automations = liveRowsStatement(
    parts.automations,
    {
      ordered: false,
      columns: { automationId: outerJoined(automation.id), items: LIVE_COUNT },
      instants: { updatedAt: sql<Date>`max(${inboxItem.updatedAt})` },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxItem)
        .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId))
        .leftJoin(automation, eq(automation.id, agentTable.automationId))
        .where(sql`false`)
        .groupBy(automation.id),
  );

  return { items, taskless, tasks, automations };
}

type LiveMessageRow = (typeof SCOPE_INBOX_PARTS.messages.row)["Encoded"];

function taskCarried(taskId: string, reached: SQL): SQL | undefined {
  const onTask = and(eq(inboxItem.taskId, taskId), reached);

  const latestSettled = queryBuilder
    .select({ id: inboxItem.id })
    .from(inboxItem)
    .where(and(onTask, ne(inboxItem.status, INBOX_STATUS.OPEN)))
    .orderBy(...LATEST_FIRST)
    .limit(INBOX_BOUNDS.MAX_ITEMS_READ);

  return and(
    onTask,
    or(eq(inboxItem.status, INBOX_STATUS.OPEN), inArray(inboxItem.id, latestSettled)),
  );
}

export interface InboxReader {
  readonly userId: string;
}

function openAskOf(read: SQL | undefined): SQL {
  return inArray(
    MESSAGE.id,
    queryBuilder.select({ id: inboxItem.openAskMessageId }).from(inboxItem).where(read),
  );
}

function ofMessages(where: SQL): SQL {
  return inArray(
    attachment.inboxMessageId,
    queryBuilder.select({ id: inboxMessage.id }).from(inboxMessage).where(where),
  );
}

export function filesStatement(where: SQL) {
  return filesWhere(ofMessages(where));
}

export function filesWhere(where: SQL) {
  return liveRowsStatement(
    SCOPE_INBOX_PARTS.files,
    {
      ordered: false,
      columns: {
        attachmentId: attachment.id,
        messageId: attachment.inboxMessageId,
        name: columnAs<string>(attachment.name),
        mediaType: attachment.contentType,
        width: attachment.width,
        height: attachment.height,
        marks: attachment.marks,
        comparison: attachment.comparison,
        position: attachment.position,
      },
    },
    (selection) =>
      queryBuilder.select(selection).from(attachment).where(and(where, NOT_A_PAIRED_BEFORE)),
  );
}

function itemsLiveStatements(reader: InboxReader, read: SQL | undefined, chosen?: SQL) {
  const readerId = reader.userId;
  const itemIds = queryBuilder.select({ id: inboxItem.id }).from(inboxItem).where(read);

  const latestMessage =
    and(
      inArray(inboxMessage.itemId, itemIds),
      chosen ?? windowMessages(qualified(inboxMessage, inboxMessage.itemId)),
      messageShown(inboxMessage),
    ) ?? sql`false`;

  const columns = {
    id: inboxItem.id,
    agentId: inboxItem.agentId,
    key: inboxItem.key,
    revision: inboxItem.revision,
    version: inboxItem.version,
    title: inboxItem.title,
    needsReply: inboxItem.needsReply,
    status: inboxItem.status,
    startedBy: inboxItem.userId,
    startedByName: INBOX_ITEM_COLUMNS.startedByName,
    waitsOn: WAITS_ON,
    waitsOnName: WAITS_ON_NAME,
    addressed: ADDRESSED,
    answeredBy: inboxItem.answeredBy,
    answeredByName: INBOX_ITEM_COLUMNS.answeredByName,
    closedReason: inboxItem.closedReason,
    closedBy: inboxItem.closedBy,
    closedByName: INBOX_ITEM_COLUMNS.closedByName,
    replacedBy: REPLACED_BY,
    openAskMessageId: inboxItem.openAskMessageId,
    chatThread: CHAT_THREAD,
    fromMessage: fromMessageReachedBy(readerId, threadFromMessage(readerId, ITEM_ID)),
    touched: inboxItem.touched,
    unread: UNREAD,
    markedUnread: MARKED_UNREAD,
    remindMessageId: OWN_REMINDER.messageId,
    setAside: OWN_REMINDER.setAside,
  };

  const instants = {
    postedAt: inboxItem.postedAt,
    updatedAt: inboxItem.updatedAt,
    readThrough: READ_THROUGH,
    remindAt: OWN_REMINDER.remindAt,
    snoozedUntil: OWN_REMINDER.remindAt,
    settledAt: sql`coalesce(${inboxItem.settledAt}, case when ${SETTLED} then ${inboxItem.updatedAt} end)`,
  };

  const items = liveRowsStatement(
    SCOPE_INBOX_PARTS.items,
    { ordered: false, columns, instants },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxItem)
        .leftJoinLateral(ownMark(readerId), sql`true`)
        .leftJoinLateral(ownReminder(readerId), sql`true`)
        .where(read),
  );

  const messages = liveRowsStatement(
    SCOPE_INBOX_PARTS.messages,
    {
      ordered: false,
      columns: {
        id: sql<LiveMessageRow["id"]>`${MESSAGE.id}`,
        itemId: sql<LiveMessageRow["itemId"]>`${qualified(inboxMessage, inboxMessage.itemId)}`,
        author: sql<LiveMessageRow["author"]>`${MESSAGE.author}`,
        userId: sql<LiveMessageRow["userId"]>`${MESSAGE.userId}`,
        name: sql<
          LiveMessageRow["name"]
        >`(select "name" from ${user} where ${user.id} = ${MESSAGE.userId})`,
        text: sql<LiveMessageRow["text"]>`${MESSAGE.text}`,
        ask: sql<LiveMessageRow["ask"]>`${MESSAGE.ask}`,
        answers: sql<LiveMessageRow["answers"]>`${MESSAGE.answers}`,
        addresseeId: sql<LiveMessageRow["addresseeId"]>`${MESSAGE.addresseeId}`,
        addresseeName: ADDRESSEE_NAME,
        clientKey: ownClientKey(readerId),
        slackAuthor: sql<LiveMessageRow["slackAuthor"]>`${MESSAGE.slackAuthor}`,
        viaClientId: sql<string | null>`${MESSAGE.viaClientId}`,
        viaName: VIA_NAME,
      },
      instants: { createdAt: sql<Date>`${MESSAGE.createdAt}` },
    },
    (selection) => queryBuilder.select(selection).from(inboxMessage).where(latestMessage),
  );

  return { items, messages, files: filesStatement(latestMessage) };
}

export function accountItemsLiveStatements(reader: AccountItemsReader, since: Date) {
  return accountItemsOf(reader, sql`true`, gte(inboxItem.updatedAt, since));
}

export const UNREAD_CARRIED = {
  WAITING_ON_READER: "waiting-on-reader",
  ANY: "any",
} as const;

type UnreadCarried = (typeof UNREAD_CARRIED)[keyof typeof UNREAD_CARRIED];

export interface AccountItemsReader extends InboxReader {
  readonly reached: SQL;
  readonly settledSince: Date;
  readonly unreadCarried: UnreadCarried;
}

function unreadCarriedFor(userId: string, carried: UnreadCarried): SQL {
  switch (carried) {
    case UNREAD_CARRIED.WAITING_ON_READER:
      return sql`(${WAITS_ON} = ${userId} and ${unreadFor(userId)})`;
    case UNREAD_CARRIED.ANY:
      return unreadFor(userId);
  }
}

export function accountItemsCarried(reader: AccountItemsReader): SQL {
  return and(reader.reached, withinWindow(reader)) ?? sql`true`;
}

function settledWithin({ userId, settledSince }: AccountItemsReader): SQL {
  return (
    or(
      isNotNull(remindAtFor(userId)),
      sql`greatest(${inboxItem.updatedAt}, ${inboxItem.settledAt}) >= ${settledSince}`,
    ) ?? sql`true`
  );
}

function withinWindow(reader: AccountItemsReader): SQL {
  return (
    or(
      eq(inboxItem.status, INBOX_STATUS.OPEN),
      settledWithin(reader),
      unreadCarriedFor(reader.userId, reader.unreadCarried),
    ) ?? sql`true`
  );
}

export function accountSettledFrom(db: MemberDatabase): InboxStoreEffect<number> {
  const activity = sql`greatest(${inboxItem.updatedAt}, ${inboxItem.settledAt})`;
  const carried = unreadCarriedFor(db.userId, UNREAD_CARRIED.WAITING_ON_READER);

  const read = db
    .selectNewestInboxItems(
      { at: activity, among: SETTLED },
      (at) => sql<number>`floor(extract(epoch from ${at}) * 1000)::float8`,
      and(isNull(remindAtFor(db.userId)), sql`not coalesce(${carried}, false)`),
    )
    .offset(INBOX_RECENT.SETTLED_COUNT - 1)
    .limit(1);

  return Effect.map(read, ([row]) => row?.key ?? 0);
}

export interface OlderItemsPast {
  readonly updatedAt: string;
  readonly id: string;
}

function accountOlderItems(reader: AccountItemsReader, workspaceId?: string): SQL {
  const inWorkspace =
    workspaceId === undefined ? undefined : eq(inboxItem.organizationId, workspaceId);

  return and(reader.reached, not(withinWindow(reader)), inWorkspace) ?? sql`false`;
}

function olderItemsPast(
  reader: AccountItemsReader,
  past: OlderItemsPast | undefined,
  workspaceId: string | undefined,
): SQL {
  const beyond =
    past === undefined
      ? undefined
      : sql`(${inboxItem.updatedAt}, ${inboxItem.id}) < (${past.updatedAt}::timestamptz, ${past.id}::uuid)`;

  return and(accountOlderItems(reader, workspaceId), beyond) ?? sql`false`;
}

const OLDER_FIRST = [desc(inboxItem.updatedAt), desc(inboxItem.id)] as const;

const OLDER_PLACE = {
  id: inboxItem.id,
  updatedAt: sql<string>`${inboxItem.updatedAt}::text`.as("updated_at_text"),
};

export interface OlderItemsPage {
  readonly keys: readonly string[];
  readonly end: OlderItemsPast | undefined;
}

export function accountOlderItemsPage(
  reader: AccountItemsReader,
  past: OlderItemsPast | undefined,
  workspaceId: string | undefined,
): InboxStoreEffect<OlderItemsPage> {
  const read = Database.use((db) =>
    db
      .select(OLDER_PLACE)
      .from(inboxItem)
      .where(olderItemsPast(reader, past, workspaceId))
      .orderBy(...OLDER_FIRST)
      .limit(INBOX_OLDER_PAGE_SIZE + 1),
  );

  return Effect.map(read, (rows) => {
    const page = rows.slice(0, INBOX_OLDER_PAGE_SIZE);
    const last = rows.length > INBOX_OLDER_PAGE_SIZE ? page.at(-1) : undefined;

    return {
      keys: page.map((row) => row.id),
      end: last === undefined ? undefined : { updatedAt: last.updatedAt, id: last.id },
    };
  });
}

export function accountOlderItemsKeyed(
  reader: AccountItemsReader,
  keys: readonly string[],
  workspaceId: string | undefined,
): SQL {
  return sql`${queryBuilder
    .select({ id: inboxItem.id })
    .from(inboxItem)
    .where(and(liveKeysBound(inboxItem.id, keys), accountOlderItems(reader, workspaceId)))}`;
}

export function accountOlderItemsPageStatements(
  reader: AccountItemsReader,
  keys: readonly string[],
  workspaceId: string | undefined,
) {
  return stampsAndItemsOf(
    reader,
    and(liveKeysBound(inboxItem.id, keys), accountOlderItems(reader, workspaceId)),
  );
}

function accountItemsOf(reader: AccountItemsReader, narrowed: SQL, changed: SQL) {
  const carried = and(accountItemsCarried(reader), narrowed);

  return stampsAndItemsOf(reader, carried, and(carried, changed));
}

function stampsAndItemsOf(
  reader: InboxReader,
  stamped: SQL | undefined,
  whole: SQL | undefined = stamped,
) {
  const { userId } = reader;

  const stamps = liveRowsStatement(
    INBOX_ITEMS_READ.parts.stamps,
    {
      ordered: false,
      columns: {
        id: inboxItem.id,
        taskId: inboxItem.taskId,
        agentId: inboxItem.agentId,
        revision: inboxItem.revision,
        version: inboxItem.version,
        status: inboxItem.status,
        touched: inboxItem.touched,
        unread: UNREAD,
        waitsOn: WAITS_ON,
        channelId: inboxItem.organizationId,
        messages: sql<number>`(select count(*)::int from ${inboxMessage} where ${and(sql`${qualified(inboxMessage, inboxMessage.itemId)} = ${ITEM_ID}`, messageShown(inboxMessage))})`,
        remindMessageId: OWN_REMINDER.messageId,
        setAside: OWN_REMINDER.setAside,
      },
      instants: {
        updatedAt: inboxItem.updatedAt,
        remindAt: OWN_REMINDER.remindAt,
        snoozedUntil: OWN_REMINDER.remindAt,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxItem)
        .leftJoinLateral(ownMark(userId), sql`true`)
        .leftJoinLateral(ownReminder(userId), sql`true`)
        .where(stamped),
  );

  return { stamps, ...itemsLiveStatements(reader, whole) };
}

export function markedThreadIds(moved: SyncMoved): readonly string[] {
  return moved.keys(readStateSync, readState.scopeId).filter((id) => id !== "");
}

function threadMarkedItems(moved: SyncMoved): SQL | undefined {
  const threads = markedThreadIds(moved);

  if (threads.length === 0) return undefined;

  return inArray(
    inboxItem.id,
    queryBuilder
      .select({ id: inboxMessage.itemId })
      .from(inboxMessage)
      .where(
        and(
          liveKeysIn(inboxMessage.agentId, moved.keys(readStateSync, readState.targetId)),
          or(
            liveKeysIn(inboxMessage.chatId, threads),
            liveKeysIn(inboxMessage.threadRoot, threads),
          ),
        ),
      ),
  );
}

function remindedItems(moved: SyncMoved): SQL | undefined {
  const messages = moved.keys(laterItemSync, laterItem.messageId);

  if (messages.length === 0) return undefined;

  return inArray(
    inboxItem.id,
    queryBuilder
      .select({ id: inboxMessage.itemId })
      .from(inboxMessage)
      .where(liveKeysIn(inboxMessage.id, messages)),
  );
}

const ITEM_NAMERS = [inboxMessageSync, readStateSync, attachmentSync, taskSync, agentSync];

function movedItems(moved: SyncMoved): SQL {
  const members = moved.keys(userSync, user.id);

  const named = (kind: typeof TOPIC.TASK | typeof TOPIC.AGENT) =>
    ITEM_NAMERS.flatMap((table) => moved.topics(table, kind));

  const assigned = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(liveKeysIn(task.assigneeId, members));

  const authored = queryBuilder
    .select({ id: inboxMessage.itemId })
    .from(inboxMessage)
    .where(liveKeysIn(inboxMessage.userId, members));

  return (
    or(
      liveKeysIn(inboxItem.id, moved.keys(inboxItemSync, inboxItem.id)),
      liveKeysIn(inboxItem.taskId, named(TOPIC.TASK)),
      liveKeysIn(inboxItem.agentId, named(TOPIC.AGENT)),
      liveKeysIn(inboxItem.userId, members),
      liveKeysIn(inboxItem.answeredBy, members),
      liveKeysIn(inboxItem.closedBy, members),
      liveKeysIn(inboxItem.addresseeId, members),
      members.length === 0 ? undefined : inArray(inboxItem.taskId, assigned),
      members.length === 0 ? undefined : inArray(inboxItem.id, authored),
      remindedItems(moved),
      threadMarkedItems(moved),
    ) ?? sql`false`
  );
}

function movedMessagesOf(read: SQL | undefined, moved: SyncMoved): SQL | undefined {
  const files = moved.keys(attachmentSync, attachment.id);

  const filed =
    files.length === 0
      ? undefined
      : inArray(
          MESSAGE.id,
          queryBuilder
            .select({ id: attachment.inboxMessageId })
            .from(attachment)
            .where(liveKeysIn(attachment.id, files)),
        );

  return or(
    liveKeysIn(inboxMessage.id, moved.keys(inboxMessageSync, inboxMessage.id)),
    filed,
    liveKeysIn(inboxMessage.userId, moved.keys(userSync, user.id)),
    sql`${MESSAGE.ask} ->> 'status' = ${INBOX_ASK_STATUS.OPEN}`,
    openAskOf(read),
  );
}

function movesReader(reader: AccountItemsReader): AccountItemsReader {
  return { ...reader, unreadCarried: UNREAD_CARRIED.ANY };
}

export function accountItemsDeltaStatements(
  reader: AccountItemsReader,
  moved: SyncMoved,
  paged: boolean,
) {
  const moves = movesReader(reader);

  const heldPastWindow = threadMarkedItems(moved);
  const carried = and(reader.reached, or(withinWindow(moves), heldPastWindow), movedItems(moved));

  if (!paged) return stampsAndItemsOf(reader, carried);

  return {
    stamps: stampsAndItemsOf(reader, carried).stamps,
    ...itemsLiveStatements(reader, carried, movedMessagesOf(carried, moved)),
  };
}

export function accountItemsThreadLost(reader: AccountItemsReader, moved: SyncMoved) {
  const tasks = moved.named(inboxMessageSync, inboxMessage.id, TOPIC.TASK);

  if (tasks.length === 0) return undefined;

  const agents = new Map(
    moved.named(inboxMessageSync, inboxMessage.id, TOPIC.AGENT).map((row) => [row.key, row.topics]),
  );

  const rows = JSON.stringify(
    tasks.map((row) => ({ id: row.key, tasks: row.topics, agents: agents.get(row.key) ?? [] })),
  );

  const reached = sql`(${inboxItem.taskId}::text in (select jsonb_array_elements_text(moved.tasks)) or ${inboxItem.agentId}::text in (select jsonb_array_elements_text(moved.agents)))`;

  const carried = queryBuilder
    .select({ one: inboxItem.id })
    .from(inboxItem)
    .where(and(accountItemsCarried(movesReader(reader)), reached));

  return queryBuilder
    .select({ id: sql<string>`moved.id`.as("id") })
    .from(sql`jsonb_to_recordset(${rows}::jsonb) as moved(id text, tasks jsonb, agents jsonb)`)
    .where(
      and(
        sql`not exists (select 1 from ${inboxMessage} where ${inboxMessage.id} = moved.id::uuid)`,
        exists(carried),
      ),
    );
}

export function accountItemsPageStatements(
  reader: AccountItemsReader,
  since: Date,
  keys: readonly string[],
) {
  return accountItemsOf(reader, liveKeysIn(inboxItem.id, keys), gte(inboxItem.updatedAt, since));
}

function jsonArray(value: SQL): SQL {
  return sql`(case when jsonb_typeof(${value}) = 'array' then ${value} else '[]'::jsonb end)`;
}

function anyTextHolding(array: SQL, pattern: string): SQL {
  return sql`exists (select 1 from jsonb_array_elements_text(${jsonArray(array)}) as said(words) where said.words ilike ${pattern})`;
}

function anyObjectHolding(array: SQL, words: (each: SQL) => SQL): SQL {
  return sql`exists (select 1 from jsonb_array_elements(${jsonArray(array)}) as listed(each) where ${words(sql`listed.each`)})`;
}

const BOOLEAN_WORDS = { TRUE: fieldValueWords(true), FALSE: fieldValueWords(false) } as const;

function booleanValueHolding(value: SQL, pattern: string): SQL {
  return sql`(jsonb_typeof(${value}) = 'boolean' and (case when ${value} = 'true'::jsonb then ${BOOLEAN_WORDS.TRUE} else ${BOOLEAN_WORDS.FALSE} end) ilike ${pattern})`;
}

const JSON_ESCAPED = /["\\\p{Cc}]/u;

function jsonTextMayHold(value: SQL, token: string, pattern: string): SQL {
  return JSON_ESCAPED.test(token) ? sql`true` : sql`(${value}::text ilike ${pattern})`;
}

function messageHolding(token: string, pattern: string): SQL {
  const ask = sql`${inboxMessage.ask}`;
  const answers = sql`${inboxMessage.answers}`;
  const askType = sql`(${ask} ->> 'type')`;

  const asked = sql`(
    (${askType} = ${INBOX_ASK.DECIDE} and ${anyObjectHolding(sql`(${ask} -> 'options')`, (each) => sql`(${each} ->> 'label' ilike ${pattern} or ${each} ->> 'detail' ilike ${pattern})`)})
    or (${askType} = ${INBOX_ASK.DO} and ${anyTextHolding(sql`(${ask} -> 'steps')`, pattern)})
    or (${askType} = ${INBOX_ASK.ANSWER} and ${anyObjectHolding(sql`(${ask} -> 'fields')`, (each) => sql`(${each} ->> 'label' ilike ${pattern} or ${anyTextHolding(sql`(${each} -> 'options')`, pattern)})`)})
  )`;

  const values = sql`(${answers} -> 'values')`;

  const answered = sql`(
    ${anyTextHolding(sql`(${answers} -> 'choices')`, pattern)}
    or ${anyObjectHolding(values, (each) => sql`(${each} ->> 'label' ilike ${pattern} or (jsonb_typeof(${each} -> 'value') <> 'boolean' and ${each} -> 'value' #>> '{}' ilike ${pattern}))`)}
  )`;

  const yesOrNo = Object.values(BOOLEAN_WORDS).some((words) => words.includes(token))
    ? anyObjectHolding(values, (each) => booleanValueHolding(sql`(${each} -> 'value')`, pattern))
    : sql`false`;

  return sql`(${inboxMessage.text} ilike ${pattern} or (${jsonTextMayHold(ask, token, pattern)} and ${asked}) or (${jsonTextMayHold(answers, token, pattern)} and ${answered}) or ${yesOrNo})`;
}

function itemHolding(token: string): SQL | undefined {
  const pattern = containing(token);

  const inThread = exists(
    queryBuilder
      .select({ one: inboxMessage.id })
      .from(inboxMessage)
      .where(and(eq(inboxMessage.itemId, inboxItem.id), messageHolding(token, pattern))),
  );

  const inTaskName = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, inboxItem.taskId), ilike(task.name, pattern))),
  );

  const inAgentName = and(
    isNull(inboxItem.taskId),
    exists(
      queryBuilder
        .select({ one: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, inboxItem.agentId), ilike(AGENT_SHOWN_NAME, pattern))),
    ),
  );

  return or(ilike(inboxItem.title, pattern), inThread, inTaskName, inAgentName);
}

export function findInboxSearchHits(
  db: MemberDatabase,
  query: string,
): InboxStoreEffect<readonly string[]> {
  const tokens = searchTokens(query);

  if (tokens.length === 0) return Effect.succeed([]);

  return Effect.map(findSearchHits({ db, tokens }), (rows) => rows.map((row) => row.id));
}

const findSearchHits = SqlSchema.findAll({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    tokens: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, tokens }) =>
    db
      .selectInboxItems({ id: inboxItem.id }, and(...tokens.map(itemHolding)))
      .orderBy(...LATEST_FIRST)
      .limit(INBOX_SEARCH_LIMIT),
});

export function inboxSearchStatements(reader: InboxReader, found: readonly string[], reached: SQL) {
  return stampsAndItemsOf(reader, and(reached, liveKeysBound(inboxItem.id, found)));
}

export function taskInboxLiveStatements(reader: InboxReader, taskId: string, reached: SQL) {
  return itemsLiveStatements(reader, taskCarried(taskId, reached));
}

function goneAmong(table: typeof inboxMessage | typeof attachment, keys: readonly string[]) {
  if (keys.length === 0) return undefined;

  return sql`exists (select 1 from jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb) as moved(id) where not exists (select 1 from ${table} where ${table.id} = moved.id::uuid))`;
}

function movedTaskItems(taskId: string, moved: SyncMoved): SQL {
  const messages = moved.keys(inboxMessageSync, inboxMessage.id);
  const files = moved.keys(attachmentSync, attachment.id);
  const members = moved.topics(memberSync, TOPIC.ACCOUNT);

  const assigned =
    members.length === 0
      ? undefined
      : inArray(
          inboxItem.taskId,
          queryBuilder
            .select({ id: task.id })
            .from(task)
            .where(liveKeysIn(task.assigneeId, members)),
        );

  const whole = or(
    moved.keys(taskSync, task.id).includes(taskId) ? sql`true` : undefined,
    goneAmong(inboxMessage, messages),
    goneAmong(attachment, files),
  );

  const itemsOf = (
    column: AnyPgColumn,
    table: AnyPgTable,
    key: AnyPgColumn,
    keys: readonly string[],
  ) =>
    keys.length === 0
      ? undefined
      : inArray(
          inboxItem.id,
          queryBuilder.select({ id: column }).from(table).where(liveKeysIn(key, keys)),
        );

  return (
    or(
      liveKeysIn(inboxItem.id, moved.keys(inboxItemSync, inboxItem.id)),
      itemsOf(inboxMessage.itemId, inboxMessage, inboxMessage.id, messages),
      itemsOf(attachment.inboxItemId, attachment, attachment.id, files),
      liveKeysIn(inboxItem.id, moved.keys(readStateSync, readState.targetId)),
      remindedItems(moved),
      threadMarkedItems(moved),
      liveKeysIn(inboxItem.addresseeId, members),
      assigned,
      whole,
    ) ?? sql`false`
  );
}

export function taskInboxDeltaStatements(
  reader: InboxReader,
  taskId: string,
  moved: SyncMoved,
  reached: SQL,
) {
  return itemsLiveStatements(
    reader,
    and(taskCarried(taskId, reached), movedTaskItems(taskId, moved)),
  );
}

export function taskInboxWithheld(moved: SyncMoved, reached: SQL) {
  const keys = JSON.stringify(moved.keys(inboxItemSync, inboxItem.id));

  return queryBuilder
    .select({ id: sql<string>`moved.id`.as("id") })
    .from(sql`jsonb_array_elements_text(${keys}::jsonb) as moved(id)`)
    .leftJoin(inboxItem, sql`${inboxItem.id} = moved.id::uuid`)
    .where(or(isNull(inboxItem.id), not(reached)));
}

export function inboxThreadStatements(
  reader: InboxReader,
  itemId: string,
  keys: readonly string[] | undefined,
  reached: SQL,
) {
  const read = and(eq(inboxItem.id, itemId), reached);

  return keys === undefined
    ? itemsLiveStatements(reader, read)
    : itemsLiveStatements(reader, read, liveKeysBound(inboxMessage.id, keys));
}

function olderThan(itemId: SQLWrapper | string, before: string): SQL {
  const cursor = sql.identifier("cursor");
  const column = (name: string) => sql`${cursor}.${sql.identifier(name)}`;

  return sql`(${inboxMessage.createdAt}, ${inboxMessage.id}) < (select ${column(inboxMessage.createdAt.name)}, ${column(inboxMessage.id.name)} from ${inboxMessage} as ${cursor} where ${column(inboxMessage.id.name)} = ${before} and ${column(inboxMessage.itemId.name)} = ${itemId})`;
}

const findOlderMessages = SqlSchema.findAll({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    itemId: Schema.String,
    before: Schema.String,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, itemId, before }) =>
    db
      .selectInboxItems(
        { id: inboxMessage.id },
        and(eq(inboxMessage.itemId, itemId), olderThan(itemId, before), messageShown(inboxMessage)),
      )
      .innerJoin(inboxMessage, eq(inboxItem.id, inboxMessage.itemId))
      .orderBy(desc(inboxMessage.createdAt), desc(inboxMessage.id))
      .limit(INBOX_BOUNDS.MAX_MESSAGES_READ + 1),
});

export interface InboxThreadOlderPage {
  readonly keys: readonly string[];
  readonly older: boolean;
}

export function inboxThreadOlderPage(
  db: MemberDatabase,
  itemId: string,
  before: string,
): InboxStoreEffect<InboxThreadOlderPage> {
  return Effect.map(findOlderMessages({ db, itemId, before }), (rows) => ({
    keys: rows.slice(0, INBOX_BOUNDS.MAX_MESSAGES_READ).map((row) => row.id),
    older: rows.length > INBOX_BOUNDS.MAX_MESSAGES_READ,
  }));
}

export function chatAskLiveStatements(
  reader: InboxReader,
  agentId: string,
  messageIds: SQLWrapper,
  reached: SQL,
) {
  return itemsLiveStatements(
    reader,
    and(eq(inboxItem.agentId, agentId), reached, sql`${inboxItem.key} = any(array(${messageIds}))`),
  );
}

function scopeItems(
  scope: InboxScope,
  settledLimit: number,
  keysFor?: string,
  standing?: InboxStatus,
): InboxStoreEffect<readonly InboxItem[]> {
  const open = standing === undefined || standing === INBOX_STATUS.OPEN;

  const settled =
    standing === undefined ? {} : standing === INBOX_STATUS.OPEN ? undefined : { status: standing };

  return Effect.map(
    Effect.all(
      [
        open ? findOpenItems(scope) : Effect.succeed([]),
        settled === undefined
          ? Effect.succeed([])
          : findSettledItems({ ...scope, limit: settledLimit, ...settled }),
      ],
      { concurrency: 2 },
    ),
    ([opened, kept]) => [...opened, ...kept].map((row) => storedItem(row, keysFor).item),
  );
}

const findItem = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, itemId: Schema.String }),
  Result: InboxRowSchema,
  execute: ({ db, itemId }) =>
    db.selectInboxItems(inboxColumns(db.userId), eq(inboxItem.id, itemId)),
});

const findItemHome = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, itemId: Schema.String }),
  Result: Schema.Struct({
    agentId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    workspaceId: Schema.String,
    agentKind: Schema.String,
    itemKey: Schema.String,
  }),
  execute: ({ db, itemId }) =>
    db
      .selectInboxItems(
        {
          agentId: inboxItem.agentId,
          taskId: inboxItem.taskId,
          workspaceId: inboxItem.organizationId,
          agentKind: agentTable.kind,
          itemKey: inboxItem.key,
        },
        eq(inboxItem.id, itemId),
      )
      .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId)),
});

const findItemOf = SqlSchema.findOneOption({
  Request: Schema.Struct({ readerId: Schema.String, itemId: Schema.String }),
  Result: InboxRowSchema,
  execute: ({ readerId, itemId }) =>
    Database.use((db) =>
      db.select(inboxColumns(readerId)).from(inboxItem).where(eq(inboxItem.id, itemId)),
    ),
});

const findItemScope = SqlSchema.findOne({
  Request: Schema.Struct({ itemId: Schema.String }),
  Result: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    organizationId: Schema.String,
  }),
  execute: ({ itemId }) =>
    Database.use((db) =>
      db
        .select({
          userId: inboxItem.userId,
          taskId: inboxItem.taskId,
          organizationId: inboxItem.organizationId,
        })
        .from(inboxItem)
        .where(eq(inboxItem.id, itemId)),
    ),
});

function itemScope(request: { readonly itemId: string }) {
  return findItemScope(request).pipe(Effect.catchTag("NoSuchElementError", Effect.die));
}

function excluded(column: AnyPgColumn): SQL {
  return sql`excluded.${sql.identifier(column.name)}`;
}

const READ_ON = {
  readThrough: sql`greatest(${readState.readThrough}, ${excluded(readState.readThrough)})`,
  markedUnread: false,
};

const READ_MOVES = sql`${readState.markedUnread} or ${readState.readThrough} is null or ${readState.readThrough} < ${excluded(readState.readThrough)}`;

const MARK_KEY = [readState.userId, readState.targetKind, readState.targetId, readState.scopeId];

function itemMarkKey({ userId }: MemberDatabase) {
  return {
    userId: sql<string>`${userId}::text`.as(readState.userId.name),
    targetKind: sql<ReadStateTargetKind>`${READ_STATE_TARGET.INBOX_ITEM}::text`.as(
      readState.targetKind.name,
    ),
    targetId: sql<string>`${inboxItem.id}::text`.as(readState.targetId.name),
    scopeId: sql<string>`''`.as(readState.scopeId.name),
  };
}

const ReaderItemSchema = Schema.Struct({ db: MemberDatabaseSchema, itemId: Schema.String });

const MarkedSchema = Schema.Struct({ itemId: Schema.String, txid: Schema.String });

const upsertRead = SqlSchema.findOneOption({
  Request: ReaderItemSchema,
  Result: MarkedSchema,
  execute: ({ db, itemId }) =>
    Database.use((store) =>
      store
        .insert(readState)
        .select(
          db.selectInboxItems(
            {
              ...itemMarkKey(db),
              readThrough: inboxItem.updatedAt,
              markedUnread: sql<boolean>`false`.as(readState.markedUnread.name),
            },
            and(eq(inboxItem.id, itemId), not(IN_THREAD)),
          ),
        )
        .onConflictDoUpdate({
          target: MARK_KEY,
          set: READ_ON,
          setWhere: READ_MOVES,
        })
        .returning({ itemId: readState.targetId, txid: CURRENT_TXID }),
    ),
});

const upsertUnread = SqlSchema.findOneOption({
  Request: ReaderItemSchema,
  Result: MarkedSchema,
  execute: ({ db, itemId }) =>
    Database.use((store) =>
      store
        .insert(readState)
        .select(
          db.selectInboxItems(
            {
              ...itemMarkKey(db),
              markedUnread: sql<boolean>`true`.as(readState.markedUnread.name),
            },
            and(eq(inboxItem.id, itemId), not(IN_THREAD)),
          ),
        )
        .onConflictDoUpdate({
          target: MARK_KEY,
          set: { markedUnread: true },
          setWhere: sql`not ${readState.markedUnread}`,
        })
        .returning({ itemId: readState.targetId, txid: CURRENT_TXID }),
    ),
});

const upsertSeen = SqlSchema.findOneOption({
  Request: ReaderItemSchema,
  Result: MarkedSchema,
  execute: ({ db, itemId }) =>
    Database.use((store) =>
      store
        .insert(readState)
        .select(
          db.selectInboxItems(
            {
              ...itemMarkKey(db),
              readThrough: inboxItem.updatedAt,
            },
            and(eq(inboxItem.id, itemId), not(IN_THREAD)),
          ),
        )
        .onConflictDoUpdate({
          target: MARK_KEY,
          set: { readThrough: READ_ON.readThrough },
          setWhere: sql`${readState.readThrough} is null or ${readState.readThrough} < ${excluded(readState.readThrough)}`,
        })
        .returning({ itemId: readState.targetId, txid: CURRENT_TXID }),
    ),
});

const findItemMessageSent = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    itemId: Schema.String,
    messageId: Schema.String,
  }),
  Result: Schema.Struct({ createdAt: InstantColumnSchema }),
  execute: ({ db, itemId, messageId }) =>
    db
      .selectInboxItems(
        { createdAt: inboxMessage.createdAt },
        and(
          eq(inboxItem.id, itemId),
          sql`${qualified(inboxMessage, inboxMessage.id)}::text = ${messageId}`,
        ),
      )
      .innerJoin(inboxMessage, eq(inboxItem.id, inboxMessage.itemId)),
});

const upsertUnreadThrough = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, itemId: Schema.String, through: Schema.Date }),
  Result: MarkedSchema,
  execute: ({ db, itemId, through }) =>
    Database.use((store) =>
      store
        .insert(readState)
        .select(
          db.selectInboxItems(
            {
              ...itemMarkKey(db),
              readThrough: sql<Date>`${through.toISOString()}::timestamptz`.as(
                readState.readThrough.name,
              ),
              markedUnread: sql<boolean>`true`.as(readState.markedUnread.name),
            },
            and(eq(inboxItem.id, itemId), not(IN_THREAD)),
          ),
        )
        .onConflictDoUpdate({
          target: MARK_KEY,
          set: { readThrough: excluded(readState.readThrough), markedUnread: true },
          setWhere: sql`not ${readState.markedUnread} or ${readState.readThrough} is distinct from ${excluded(readState.readThrough)}`,
        })
        .returning({ itemId: readState.targetId, txid: CURRENT_TXID }),
    ),
});

type ReaderItem = typeof ReaderItemSchema.Type;

function markedOn(
  item: InboxStoreEffect<Option.Option<typeof MarkedSchema.Type>>,
  { db, itemId }: ReaderItem,
  mark: Parameters<typeof markAsksInThreads>[2],
  unreadThrough?: Date,
): InboxStoreEffect<Option.Option<{ readonly txid: string }>> {
  return Effect.flatMap(item, (marked) =>
    Option.isSome(marked)
      ? Effect.succeed(marked)
      : Effect.map(
          markAsksInThreads(db, eq(inboxItem.id, itemId), mark, unreadThrough),
          ([thread]) => Option.fromUndefinedOr(thread),
        ),
  );
}

const markItemRead = (request: ReaderItem) => markedOn(upsertRead(request), request, ASK_MARK.READ);

const markItemSettled = (request: ReaderItem) =>
  markedOn(upsertRead(request), request, ASK_MARK.SETTLED);

const markItemSeen = (request: ReaderItem) => markedOn(upsertSeen(request), request, ASK_MARK.SEEN);

const markItemUnread = (request: ReaderItem) =>
  markedOn(upsertUnread(request), request, ASK_MARK.UNREAD);

const markItemUnreadThrough = (request: ReaderItem, through: Date) =>
  markedOn(upsertUnreadThrough({ ...request, through }), request, ASK_MARK.UNREAD, through);

const findReaderUnread = SqlSchema.findOneOption({
  Request: ReaderItemSchema,
  Result: Schema.Struct({ unread: Schema.Boolean }),
  execute: ({ db, itemId }) =>
    db.selectInboxItems({ unread: unreadFor(db.userId) }, eq(inboxItem.id, itemId)),
});

const findReachedItem = SqlSchema.findOneOption({
  Request: ReaderItemSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, itemId }) => db.selectInboxItems({ id: inboxItem.id }, eq(inboxItem.id, itemId)),
});

const upsertAllRead = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, workspaceId: Schema.NullOr(Schema.String) }),
  Result: MarkedSchema,
  execute: ({ db, workspaceId }) =>
    Database.use((store) =>
      store
        .insert(readState)
        .select(
          db.selectInboxItems(
            {
              ...itemMarkKey(db),
              readThrough: inboxItem.updatedAt,
              markedUnread: sql<boolean>`false`.as(readState.markedUnread.name),
            },
            and(
              workspaceId === null ? undefined : eq(inboxItem.organizationId, workspaceId),
              unreadFor(db.userId),
              not(IN_THREAD),
            ),
          ),
        )
        .onConflictDoUpdate({
          target: MARK_KEY,
          set: READ_ON,
          setWhere: READ_MOVES,
        })
        .returning({ itemId: readState.targetId, txid: CURRENT_TXID }),
    ),
});

const answerItem = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    itemId: Schema.String,
    revision: Schema.Number,
    askId: Schema.String,
    answerKey: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ db, itemId, revision, askId, answerKey, now }) =>
    db
      .updateInboxItems(
        {
          ...settlementColumns({
            status: INBOX_STATUS.ANSWERED,
            answerKey,
            answeredBy: db.userId,
            settledAt: now,
          }),
          updatedAt: now,
          touched: TOUCHED,
        },
        and(
          eq(inboxItem.id, itemId),
          eq(inboxItem.revision, revision),
          eq(inboxItem.openAskMessageId, askId),
          itemMovesTo(INBOX_STATUS.ANSWERED),
        ),
      )
      .returning({ id: inboxItem.id, txid: CURRENT_TXID }),
});

const acknowledgeNotice = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    itemId: Schema.String,
    revision: Schema.Number,
    answerKey: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ db, itemId, revision, answerKey, now }) =>
    db
      .updateInboxItems(
        {
          ...settlementColumns({
            status: INBOX_STATUS.ANSWERED,
            answerKey,
            answeredBy: db.userId,
            settledAt: now,
          }),
          touched: TOUCHED,
        },
        and(
          eq(inboxItem.id, itemId),
          eq(inboxItem.revision, revision),
          itemMovesTo(INBOX_STATUS.ANSWERED),
          NOTICE,
        ),
      )
      .returning({ id: inboxItem.id, txid: CURRENT_TXID }),
});

function itemAsWritten(
  readerId: string,
  itemId: string,
  keysFor?: string,
): InboxStoreEffect<InboxItem> {
  return findItemOf({ readerId, itemId }).pipe(
    Effect.flatMap(Effect.fromOption),
    Effect.catchTag("NoSuchElementError", Effect.die),
    Effect.map((row) => storedItem(row, keysFor).item),
  );
}

function writtenMessage(
  message: typeof MessageWriteSchema.Type,
): InboxStoreEffect<{ readonly id: string }> {
  return insertMessage(message).pipe(
    Effect.flatMap(Effect.fromOption),
    Effect.catchTag("NoSuchElementError", Effect.die),
  );
}

type PictureAddress = (pictureId: string) => string;

function withPictureAddresses(
  body: string,
  pictureOfPath: (path: string) => string | undefined,
  addressOf: PictureAddress,
): string {
  return body.replace(
    INBOX_PICTURE_IN_WORDS,
    (whole: string, _alt: string, destination: string, offset: number) => {
      const id = insideCode(body, offset)
        ? undefined
        : pictureOfPath(inboxPictureDestination(destination));

      if (id === undefined) return whole;

      return `${whole.slice(0, whole.length - destination.length)}${addressOf(id)}`;
    },
  );
}

const memberCloseItem = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    itemId: Schema.String,
    revision: Schema.Number,
    closeKey: Schema.String,
    closeNotice: Schema.NullOr(Schema.Literals(Object.values(CLOSE_NOTICE))),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ db, itemId, revision, closeKey, closeNotice, now }) =>
    db
      .updateInboxItems(
        {
          ...settlementColumns({
            status: INBOX_STATUS.CLOSED,
            answerKey: closeKey,
            closedBy: db.userId,
            closedReason: null,
            closeNotice,
            settledAt: now,
          }),
          updatedAt: now,
          touched: TOUCHED,
        },
        and(
          eq(inboxItem.id, itemId),
          eq(inboxItem.revision, revision),
          itemMovesTo(INBOX_STATUS.CLOSED),
        ),
      )
      .returning({ id: inboxItem.id, txid: CURRENT_TXID }),
});

interface PostView {
  readonly title: string;
  readonly needsReply: boolean;
}

export type PostPicture = StoredInboxImage & { readonly name: string };

export interface KeptRecordingPair {
  readonly before: MessageFileToKeep;
  readonly beforeLabel?: string | undefined;
  readonly afterLabel?: string | undefined;
}

export type InboxBodyPicture = MessageFileToKeep & {
  readonly path: string;
  readonly pair?: KeptRecordingPair;
};

interface PostWrite {
  readonly key: string;
  readonly view: PostView;
  readonly body: (addressOf: PictureAddress) => string;
  readonly ask: InboxAsk | undefined;
  readonly pictures: readonly MessageFile[];
  readonly addresseeId: string | null;
  readonly onChatRow: boolean;
  readonly clientKey: string | null;
  readonly cause?: WorkCause | undefined;
}

interface LockedWorkspace {
  readonly organizationId: string;
  readonly workspaceStep: string;
}

interface LockedAgent extends LockedWorkspace {
  readonly kind: AgentKind;
  readonly conversationId: string;
}

function itemPlace(agent: InboxAgent, itemId: string): InboxItemPlace {
  return { kind: LINK_DESTINATION.INBOX_ITEM, agentId: agent.agentId, itemId };
}

function pictureAddressOf(
  agent: InboxAgent,
  workspace: LockedWorkspace,
  itemId: string,
): PictureAddress {
  const place = itemPlace(agent, itemId);

  return (pictureId) => inboxAttachmentAddress(place, pictureId, workspace.workspaceStep);
}

interface PathFile extends MessageFile {
  readonly path: string;
}

interface PicturesByPath {
  readonly kept: readonly MessageFile[];
  readonly idOf: (path: string) => string | undefined;
}

interface PathFiles {
  readonly drawn: readonly PathFile[];
  readonly befores: readonly MessageFile[];
}

function picturesByPath(pictures: PathFiles): PicturesByPath {
  const kept = [
    ...pictures.drawn.map(({ path: _path, ...picture }) => picture),
    ...pictures.befores,
  ];

  const ids = new Map<string, string>();

  for (const picture of pictures.drawn) {
    if (!ids.has(picture.path)) ids.set(picture.path, picture.stored.id);
  }

  return { kept, idOf: (path) => ids.get(path) };
}

function comparisonOf(pair: KeptRecordingPair, before: MessageFile): RecordingComparisonWire {
  return {
    beforeId: before.stored.id,
    ...(pair.beforeLabel === undefined ? undefined : { beforeLabel: pair.beforeLabel }),
    ...(pair.afterLabel === undefined ? undefined : { afterLabel: pair.afterLabel }),
    ...(before.marks === undefined ? undefined : { beforeMarks: before.marks }),
  };
}

function pathFilesOf(
  pictures: readonly InboxBodyPicture[],
): Effect.Effect<PathFiles, BlobStoreFailure, AttachmentUploads> {
  return Effect.gen(function* () {
    const drawn: PathFile[] = [];
    const befores: MessageFile[] = [];

    for (const { pair, ...picture } of pictures) {
      const file = yield* messageFileOf(picture);

      if (pair === undefined) {
        drawn.push({ ...file, path: picture.path });
        continue;
      }

      const before = yield* messageFileOf(pair.before);
      befores.push(before);
      drawn.push({ ...file, comparison: comparisonOf(pair, before), path: picture.path });
    }

    return { drawn, befores };
  });
}

interface ReplacedAsk {
  readonly id: string;
  readonly key: string;
}

export interface InboxThreadPosted {
  readonly item: InboxItem;
  readonly replaced: readonly ReplacedAsk[];
  readonly waitedOn: string | null;
  readonly repeated: boolean;
}

function replaceThreadAsksIn(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  messageId: string,
  now: Date,
): InboxStoreEffect<readonly ReplacedAsk[]> {
  return Effect.gen(function* () {
    const { userId, agentId } = agent;
    const replaced = yield* closeThreadAsks({ userId, agentId, messageId, now });

    yield* Effect.forEach(
      replaced,
      ({ id }) =>
        Effect.flatMap(
          settleOpenAsks({
            itemId: id,
            except: null,
            status: INBOX_ASK_STATUS.REPLACED,
            withdrawnReason: null,
            withdrawnAt: null,
          }),
          finishSettledAsksLater,
        ),
      { discard: true },
    );

    return replaced;
  });
}

function postColumns(view: PostView, ask: InboxAsk | undefined) {
  const needsReply = ask === undefined ? false : view.needsReply;

  return { title: view.title, needsReply, status: INBOX_STATUS.OPEN, settledAt: null } as const;
}

function askedOnChatRow(
  agentId: string,
  chatId: string,
  written: typeof MessageWriteSchema.Type,
): InboxStoreEffect<{ readonly id: string }> {
  const { itemId, text, ask, addresseeId } = written;

  return Effect.flatMap(askOnChatRow({ agentId, chatId, itemId, text, ask, addresseeId }), (row) =>
    Option.match(row, {
      onNone: () => writtenMessage(written),
      onSome: (asking) => Effect.as(keepLastWriter({ itemId, memberWroteLast: false }), asking),
    }),
  );
}

function linkAskToAgent(agent: InboxAgent, messageId: string): InboxStoreEffect<void> {
  return Effect.flatMap(readAgentOriginsUngated(agent.agentId), (origins) =>
    linkOrigins(
      { kind: ORIGIN_SUBJECT.ASK, messageId },
      origins.map((each) => ({ originId: each.id, how: ORIGIN_LINK_HOW.INHERITED })),
    ),
  );
}

function linkThreadToCause(
  agent: InboxAgent,
  locked: LockedAgent,
  messageId: string,
): InboxStoreEffect<void> {
  const poster = {
    id: agent.agentId,
    userId: agent.userId,
    conversationId: locked.conversationId,
    kind: locked.kind,
  };

  return Effect.flatMap(causeOfThread(poster), (cause) =>
    linkCause({ kind: ORIGIN_SUBJECT.MESSAGE, messageId }, cause),
  );
}

function keepPost(
  agent: InboxAgent,
  workspace: LockedAgent,
  post: PostWrite,
  now: Date,
): InboxStoreEffect<Pick<InboxThreadPosted, "item" | "replaced">> {
  const { organizationId } = workspace;

  return Effect.gen(function* () {
    yield* dropWordlessClose(agent.agentId, post.key);

    const { id: itemId, revision } = yield* upsertItem({
      ...agent,
      organizationId,
      key: post.key,
      ...postColumns(post.view, post.ask),
      addresseeId: post.addresseeId,
      now,
    }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

    const ask = post.ask === undefined ? null : { ...post.ask, status: INBOX_ASK_STATUS.OPEN };

    const written = {
      itemId,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      userId: null,
      text: post.body(pictureAddressOf(agent, workspace, itemId)),
      ask,
      answers: null,
      addresseeId: post.addresseeId,
      clientKey: post.clientKey,
      now,
    } as const;

    const message = post.onChatRow
      ? yield* askedOnChatRow(agent.agentId, post.key, written)
      : yield* writtenMessage(written);

    yield* settleOpenAsks({
      itemId,
      except: message.id,
      status: INBOX_ASK_STATUS.REPLACED,
      withdrawnReason: null,
      withdrawnAt: null,
    });

    if (revision === 1) {
      yield* post.cause === undefined
        ? linkThreadToCause(agent, workspace, message.id)
        : linkCause({ kind: ORIGIN_SUBJECT.MESSAGE, messageId: message.id }, post.cause);
    }

    if (ask !== null) {
      yield* holdAsk({ itemId, messageId: message.id });
      yield* linkAskToAgent(agent, message.id);
    }

    const replaced = ask === null ? [] : yield* replaceThreadAsksIn(agent, post.key, now);
    yield* writeMessageFiles(
      post.pictures.map((picture, position) => ({
        ...picture,
        userId: agent.userId,
        taskId: agent.taskId,
        organizationId,
        itemId,
        messageId: message.id,
        position,
        now,
      })),
    );

    return { item: yield* itemAsWritten(agent.userId, itemId), replaced };
  });
}

interface InboxThreadPost {
  readonly key: string;
  readonly title?: string | undefined;
  readonly body: string;
  readonly ask?: InboxAsk | undefined;
  readonly needsReply?: boolean | undefined;
  readonly addresseeId?: string | undefined;
  readonly onChatRow?: boolean | undefined;
  readonly clientKey?: string | undefined;
  readonly cause?: WorkCause | undefined;
}

function placeOf(
  agent: InboxAgent,
  locked: LockedWorkspace,
  post: InboxThreadPost,
): InboxStoreEffect<Result.Result<{ readonly addresseeId: string | null }, InboxPostRefusal>> {
  return Effect.gen(function* () {
    const { organizationId } = locked;

    if (post.addresseeId !== undefined) {
      const member = yield* isWorkspaceMember(post.addresseeId, organizationId);

      if (!member) return Result.fail(INBOX_POST_REFUSAL.NO_ADDRESSEE);

      const sees = yield* findReachedAgent({
        db: yield* memberDb(post.addresseeId),
        agentId: agent.agentId,
      });

      if (Option.isNone(sees)) return Result.fail(INBOX_POST_REFUSAL.ADDRESSEE_CANNOT_SEE);
    }

    return Result.succeed({ addresseeId: post.addresseeId ?? null });
  });
}

const updateItemAddressee = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, addresseeId: Schema.String }),
  execute: ({ itemId, addresseeId }) =>
    Database.use((db) => db.update(inboxItem).set({ addresseeId }).where(eq(inboxItem.id, itemId))),
});

function replaceItem(
  itemId: string,
  place: { readonly addresseeId: string | null },
): InboxStoreEffect<void> {
  return place.addresseeId === null
    ? Effect.void
    : updateItemAddressee({ itemId, addresseeId: place.addresseeId });
}

function followUp(
  agent: InboxAgent,
  workspace: LockedWorkspace,
  itemId: string,
  post: InboxThreadPost,
  pictures: PathFiles,
): InboxStoreEffect<InboxItem> {
  return Effect.suspend(() => {
    const { kept, idOf } = picturesByPath(pictures);
    const text = withPictureAddresses(post.body, idOf, pictureAddressOf(agent, workspace, itemId));

    const writer = {
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      addresseeId: post.addresseeId ?? null,
      clientKey: post.clientKey ?? null,
    } as const;

    return writeInboxMessage(agent.userId, itemId, writer, text, kept);
  }).pipe(
    Effect.flatMap(Effect.fromOption),
    Effect.catchTag("NoSuchElementError", Effect.die),
    Effect.map((written) => written.item),
  );
}

export function postInboxThread(
  agent: InboxAgent,
  post: InboxThreadPost,
  bodyPictures: readonly InboxBodyPicture[] = [],
  optionPictures: readonly PostPicture[] = [],
): InboxFileWriteEffect<Result.Result<InboxItem, InboxPostRefusal>> {
  return Effect.map(
    postInboxThreadWithReplaced(agent, post, bodyPictures, optionPictures),
    Result.map((posted) => posted.item),
  );
}

export function postInboxThreadWithReplaced(
  agent: InboxAgent,
  post: InboxThreadPost,
  bodyPictures: readonly InboxBodyPicture[] = [],
  optionPictures: readonly PostPicture[] = [],
): InboxFileWriteEffect<Result.Result<InboxThreadPosted, InboxPostRefusal>> {
  return withAttachmentUploads(
    Effect.gen(function* () {
      const pictures = yield* pathFilesOf(bodyPictures);
      const optionFiles = yield* Effect.forEach(optionPictures, messageFileOf);

      return yield* postThreadWrite(agent, post, pictures, optionFiles);
    }),
  );
}

function postThreadWrite(
  agent: InboxAgent,
  post: InboxThreadPost,
  pictures: PathFiles,
  optionFiles: readonly MessageFile[],
): InboxStoreEffect<Result.Result<InboxThreadPosted, InboxPostRefusal>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const locked = yield* lockAgent(agent);

        if (Option.isNone(locked)) return Result.fail(INBOX_POST_REFUSAL.NO_AGENT);

        const repeat =
          post.clientKey === undefined
            ? Option.none()
            : yield* agentInboxItemOfPost(agent, post.key, post.clientKey);

        if (Option.isSome(repeat)) {
          return Result.succeed({
            item: repeat.value,
            replaced: [],
            waitedOn: null,
            repeated: true,
          });
        }

        const standing = yield* findAgentItem({ ...agent, key: post.key });
        const placed = yield* placeOf(agent, locked.value, post);

        if (Result.isFailure(placed)) return Result.fail(placed.failure);

        const waitedOn = Option.isSome(standing)
          ? Option.getOrNull(yield* inboxItemWaitsOn(standing.value.id))
          : null;

        if (post.ask === undefined && Option.isSome(standing) && standing.value.asking) {
          const itemId = standing.value.id;
          yield* replaceItem(itemId, placed.success);

          const item = yield* followUp(agent, locked.value, itemId, post, pictures);

          return Result.succeed({ item, replaced: [], waitedOn, repeated: false });
        }

        const title = post.title ?? Option.getOrUndefined(standing)?.title;

        if (title === undefined) return Result.fail(INBOX_POST_REFUSAL.NO_TITLE);
        const now = yield* DateTime.nowAsDate;
        const { kept, idOf } = yield* Effect.sync(() => picturesByPath(pictures));
        const view = { title, needsReply: post.needsReply ?? true };

        const body = (addressOf: PictureAddress) =>
          withPictureAddresses(post.body, idOf, addressOf);

        const write = {
          key: post.key,
          view,
          body,
          ask: post.ask,
          pictures: [...kept, ...optionFiles],
          ...placed.success,
          onChatRow: post.onChatRow === true,
          clientKey: post.clientKey ?? null,
          ...(post.cause === undefined ? undefined : { cause: post.cause }),
        };

        const posted = yield* keepPost(agent, locked.value, write, now);

        return Result.succeed({ ...posted, waitedOn, repeated: false });
      }),
    ),
  );
}

export function readInboxAttachment(
  db: MemberDatabase,
  itemId: string,
  attachmentId: string,
): InboxStoreEffect<
  Option.Option<{ readonly contentType: InboxFile["contentType"]; readonly body: AttachmentBody }>
> {
  return Effect.map(
    findAttachment({ db, itemId, attachmentId }),
    Option.map(({ contentType, ...row }) => ({ contentType, body: attachmentBodyOf(row) })),
  );
}

export function readServedInboxAttachment(
  db: MemberDatabase,
  itemId: string,
  attachmentId: string,
  playable: PlayableVideoType,
): InboxStoreEffect<
  Option.Option<{ readonly contentType: string; readonly body: AttachmentBody }>
> {
  return Effect.map(
    findServedAttachment({ db, itemId, attachmentId, playable }),
    Option.map(({ contentType, ...row }) => ({ contentType, body: attachmentBodyOf(row) })),
  );
}

export interface WithdrawChat {
  readonly askId: string;
  readonly chatId: string;
  readonly clientKey: string;
  readonly authorName: string;
}

interface WithdrawNote {
  readonly id: string;
  readonly chatId: string;
}

function keepWithdrawChat(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  itemId: string,
  chat: WithdrawChat,
  reason: string,
  now: Date,
): InboxStoreEffect<WithdrawNote | null> {
  return Effect.gen(function* () {
    const { clientKey } = chat;

    const written = yield* insertMessage({
      itemId,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      userId: null,
      text: reason,
      ask: null,
      answers: null,
      addresseeId: null,
      clientKey,
      now,
    });

    if (Option.isNone(written)) {
      return yield* Effect.die(new Error("a message took the key while it was written"));
    }

    const placed = yield* writeManagerChatMessage(yield* memberDb(agent.userId), {
      agentId: agent.agentId,
      id: chat.chatId,
      clientKey,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: chat.authorName,
      text: reason,
      attachments: [],
      inReplyTo: chat.askId,
      broadcast: false,
      turnId: null,
      lineId: null,
      inboxMessageId: written.value.id,
      now,
    });

    if (placed.status === MANAGER_CHAT_OUTCOME.DONE) {
      return { id: written.value.id, chatId: chat.chatId };
    }

    yield* deleteMessageRow({ itemId, clientKey });

    return null;
  });
}

function quietTasksArmedAround<A, E, R>(
  itemId: string,
  settle: Effect.Effect<Option.Option<A>, E, R>,
  settledBy: (settled: A) => Option.Option<string>,
): Effect.Effect<Option.Option<A>, E, R | DatabaseServices> {
  return Effect.gen(function* () {
    const held = yield* tasksHeldByManagerAsk(itemId).pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`a Manager's ask's held tasks were not read: ${failure._tag}`),
          [],
        ),
      ),
    );

    const settled = yield* settle;

    const agentId = Option.flatMap(settled, settledBy);

    if (Option.isSome(agentId)) yield* quietTasksArmed(agentId.value, held);

    return settled;
  });
}

function quietTasksArmed(agentId: string, held: readonly string[]) {
  return Effect.andThen(quietTaskChecksTried(QUIET_TASK_SUBJECT.AGENT, agentId), () =>
    Effect.forEach(held, (taskId) => quietTaskChecksTried(QUIET_TASK_SUBJECT.TASK, taskId), {
      discard: true,
    }),
  );
}

export function closeInboxItem(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  key: string,
  reason: string,
  chat?: WithdrawChat,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* lockAgent(agent);
        const open = yield* findAgentItemOfKey({ ...agent, key });
        const held = Option.isSome(open) ? yield* tasksHeldByManagerAsk(open.value.id) : [];
        const now = yield* DateTime.nowAsDate;
        const closed = yield* closeItem({ ...agent, key, reason, now });

        if (Option.isNone(closed)) return { closed: Option.none<InboxItem>(), held };
        const itemId = closed.value.id;

        const withdrawnNote =
          chat === undefined ? null : yield* keepWithdrawChat(agent, itemId, chat, reason, now);

        const withdrawn = yield* settleOpenAsks({
          itemId,
          except: null,
          status: INBOX_ASK_STATUS.WITHDRAWN,
          withdrawnReason: reason,
          withdrawnAt: now.getTime(),
          withdrawnNote,
        });

        yield* finishSettledAsksLater(withdrawn);

        return { closed: Option.some(yield* itemAsWritten(agent.userId, itemId)), held };
      }),
    ),
  ).pipe(
    Effect.tap(({ closed, held }) =>
      Option.isSome(closed) ? quietTasksArmed(agent.agentId, held) : Effect.void,
    ),
    Effect.map(({ closed }) => closed),
  );
}

export function agentInboxItemOfKey(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  key: string,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return Effect.map(
    findAgentItemOfKey({ ...agent, key }),
    Option.map((row) => storedItem(row).item),
  );
}

export function agentInboxItemOfPost(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  key: string,
  clientKey: string,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return Effect.gen(function* () {
    const found = yield* findAgentItem({ ...agent, key });

    if (Option.isNone(found)) return Option.none();
    const itemId = found.value.id;

    return (yield* keyTaken(itemId, clientKey))
      ? Option.some(yield* itemAsWritten(agent.userId, itemId))
      : Option.none();
  });
}

export interface OpenAskInThread {
  readonly key: string;
  readonly title: string;
  readonly text: string;
}

export function askRepliedTo(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  reply: { readonly threadRoot: string; readonly clientKey: string },
): InboxStoreEffect<Option.Option<string>> {
  return Effect.map(
    findAskRepliedTo({ ...agent, ...reply }),
    Option.map(({ id }) => id),
  );
}

export function openAsksInThread(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  key: string,
): InboxStoreEffect<readonly OpenAskInThread[]> {
  return findOpenAsksInThread({ ...agent, key });
}

export function agentInboxItems(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  standing?: InboxStatus,
): InboxStoreEffect<readonly InboxItem[]> {
  return Effect.flatMap(memberDb(agent.userId), (db) =>
    scopeItems(
      { db, scope: INBOX_SCOPE.AGENT, id: agent.agentId },
      INBOX_BOUNDS.MAX_SETTLED_TOLD,
      undefined,
      standing,
    ),
  );
}

export function taskInboxItems(
  db: MemberDatabase,
  taskId: string,
): InboxStoreEffect<readonly InboxItem[]> {
  return scopeItems(
    { db, scope: INBOX_SCOPE.TASK, id: taskId },
    INBOX_BOUNDS.MAX_ITEMS_READ,
    db.userId,
  );
}

export function memberAgentInboxItems(
  db: MemberDatabase,
  agentId: string,
  standing?: InboxStatus,
): InboxStoreEffect<readonly InboxItem[]> {
  return scopeItems(
    { db, scope: INBOX_SCOPE.AGENT_OF_WORKSPACE, id: agentId },
    INBOX_BOUNDS.MAX_ITEMS_READ,
    db.userId,
    standing,
  );
}

export function memberAgentInboxItemsOfKeys(
  db: MemberDatabase,
  agentId: string,
  keys: readonly string[],
): InboxStoreEffect<readonly InboxItem[]> {
  if (keys.length === 0) return Effect.succeed([]);

  return Effect.map(findItemsOfKeys({ db, agentId, keys }), (rows) =>
    rows.map((row) => storedItem(row, db.userId).item),
  );
}

export function agentReachedInboxItems(
  { viewer, workspaceId }: { readonly viewer: AgentViewer; readonly workspaceId: string },
  of: { readonly agentId: string } | { readonly taskId: string },
  standing?: InboxStatus,
): InboxStoreEffect<readonly InboxItem[]> {
  const named =
    "agentId" in of
      ? { scope: INBOX_SCOPE.AGENT_OF_WORKSPACE, id: of.agentId }
      : { scope: INBOX_SCOPE.TASK, id: of.taskId };

  return Effect.flatMap(memberDb(viewer.userId), (db) =>
    scopeItems(
      { db, workspaceId, viewer, ...named },
      INBOX_BOUNDS.MAX_SETTLED_TOLD,
      undefined,
      standing,
    ),
  );
}

export function workspaceInboxItems(
  db: MemberDatabase,
  workspaceId: string,
): InboxStoreEffect<readonly InboxItem[]> {
  return scopeItems(
    { db, scope: INBOX_SCOPE.WORKSPACE, id: workspaceId },
    INBOX_BOUNDS.MAX_SETTLED_TOLD,
  );
}

export function memberAgentInboxStamps(
  db: MemberDatabase,
  agentId: string,
): InboxStoreEffect<readonly InboxStamp[]> {
  return scopeStamps({ db, scope: INBOX_SCOPE.AGENT_OF_WORKSPACE, id: agentId });
}

export function taskInboxStamps(
  db: MemberDatabase,
  taskId: string,
): InboxStoreEffect<readonly InboxStamp[]> {
  return scopeStamps({ db, scope: INBOX_SCOPE.TASK, id: taskId });
}

function scopeStamps(scope: InboxScope): InboxStoreEffect<readonly InboxStamp[]> {
  return Effect.map(
    Effect.all(
      [findOpenStamps(scope), findSettledStamps({ ...scope, limit: INBOX_BOUNDS.MAX_ITEMS_READ })],
      { concurrency: 2 },
    ),
    ([open, settled]) =>
      [...open, ...settled].map((row) => ({ ...row, updatedAt: row.updatedAt.getTime() })),
  );
}

export function waitingOnReader(userId: string): SQL<boolean> {
  return sql<boolean>`(${ASKING} and ${WAITS_ON} = ${userId} and not ${AGENTS_TURN})`;
}

function openOnReader(userId: string): SQL<boolean> {
  return sql<boolean>`(${inboxItem.status} = ${INBOX_STATUS.OPEN} and ${WAITS_ON} = ${userId} and not ${AGENTS_TURN})`;
}

export function askedOrAnsweredBy(userId: string): SQL<boolean> {
  return sql<boolean>`(${WAITS_ON} = ${userId} or ${inboxItem.answeredBy} = ${userId})`;
}

export function readInboxItem(
  db: MemberDatabase,
  itemId: string,
): InboxStoreEffect<Option.Option<StoredInboxItem>> {
  return Effect.map(
    findItem({ db, itemId }),
    Option.map((row) => storedItem(row, db.userId)),
  );
}

function pageMessages(before: string | null): SQL {
  const paged = and(
    sql`${inboxMessage.itemId} = ${ITEM_ID}`,
    before === null ? undefined : olderThan(ITEM_ID, before),
    messageShown(inboxMessage),
  );

  return messagesAs(
    sql`select * from ${inboxMessage} where ${paged} order by ${inboxMessage.createdAt} desc, ${inboxMessage.id} desc limit ${sql.raw(String(INBOX_BOUNDS.MAX_MESSAGES_READ + 1))}`,
  );
}

const ThreadPageRowSchema = Schema.Struct({
  status: Schema.Literals(Object.values(INBOX_STATUS)),
  openAskMessageId: Schema.NullOr(Schema.String),
  closedReason: Schema.NullOr(Schema.String),
  messages: Schema.Array(MessageRowSchema),
});

const findThreadPage = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    itemId: Schema.String,
    before: Schema.NullOr(Schema.String),
  }),
  Result: ThreadPageRowSchema,
  execute: ({ db, itemId, before }) =>
    db.selectInboxItems(
      {
        status: inboxItem.status,
        openAskMessageId: inboxItem.openAskMessageId,
        closedReason: inboxItem.closedReason,
        messages: messagesOf(pageMessages(before), db.userId),
      },
      eq(inboxItem.id, itemId),
    ),
});

export interface InboxThreadPage {
  readonly messages: readonly InboxMessage[];
  readonly older: boolean;
}

export function inboxThreadPage(
  db: MemberDatabase,
  itemId: string,
  before: string | undefined,
): InboxStoreEffect<Option.Option<InboxThreadPage>> {
  return Effect.map(
    findThreadPage({ db, itemId, before: before ?? null }),
    Option.map((row) => {
      const older = row.messages.length > INBOX_BOUNDS.MAX_MESSAGES_READ;
      const kept = older ? row.messages.slice(1) : row.messages;

      return { messages: kept.map((each) => storedMessage(each, row, undefined)), older };
    }),
  );
}

export function readInboxItemHome(
  db: MemberDatabase,
  itemId: string,
): InboxStoreEffect<Option.Option<InboxItemHome>> {
  return Effect.map(
    findItemHome({ db, itemId }),
    Option.map(({ agentId, taskId, workspaceId, agentKind, itemKey }) => {
      const messageId =
        agentKind === AGENT_KIND.MANAGER ? chatAskMessage({ key: itemKey }) : undefined;

      return messageId === undefined
        ? { agentId, taskId, workspaceId }
        : { agentId, taskId, workspaceId, messageId };
    }),
  );
}

function markerFound(
  marked: Option.Option<{ readonly txid: string }>,
  request: typeof ReaderItemSchema.Type,
): InboxStoreEffect<InboxMarked | false> {
  if (Option.isSome(marked)) return Effect.succeed({ txid: marked.value.txid });

  return Effect.map(findReachedItem(request), (found) => (Option.isSome(found) ? {} : false));
}

export function markInboxItemRead(
  db: MemberDatabase,
  itemId: string,
): InboxStoreEffect<InboxMarked | false> {
  const request = { db, itemId };

  return Effect.flatMap(markItemRead(request), (marked) => markerFound(marked, request));
}

export function markInboxItemUnread(
  db: MemberDatabase,
  itemId: string,
): InboxStoreEffect<InboxMarked | false> {
  const request = { db, itemId };

  return Effect.flatMap(markItemUnread(request), (marked) => markerFound(marked, request));
}

export function markInboxItemSeen(
  db: MemberDatabase,
  itemId: string,
): InboxStoreEffect<(InboxMarked & { readonly unread: boolean }) | false> {
  const request = { db, itemId };

  return Effect.gen(function* () {
    const marked = yield* markerFound(yield* markItemSeen(request), request);

    if (marked === false) return false;
    const read = yield* findReaderUnread(request);

    return { ...marked, unread: Option.isSome(read) && read.value.unread };
  });
}

export function markInboxItemUnreadFrom(
  db: MemberDatabase,
  itemId: string,
  messageId: string,
): InboxStoreEffect<InboxMarked | false> {
  return Effect.gen(function* () {
    const sent = yield* findItemMessageSent({ db, itemId, messageId });

    if (Option.isNone(sent)) return false;
    const through = new Date(unreadThroughOf(sent.value.createdAt.getTime()));
    const marked = yield* markItemUnreadThrough({ db, itemId }, through);

    return yield* markerFound(marked, { db, itemId });
  });
}

const OPEN_ASK_FIRST = sql`(select ${inboxItem.openAskMessageId} from ${inboxItem} where ${inboxItem.id} = ${inboxMessage.itemId})`;

function remindedOn(
  userId: string,
  thread: ThreadMessages,
  until: Date,
  messageId: string | null,
): InboxStoreEffect<string | false> {
  return Effect.gen(function* () {
    const asked =
      messageId === null
        ? yield* messageInThread(thread, (message) => sql`${message.id} = ${OPEN_ASK_FIRST}`)
        : yield* messageInThread(thread, (message) => sql`${message.id}::text = ${messageId}`);

    const target =
      Option.isSome(asked) || messageId !== null
        ? asked
        : yield* messageInThread(thread, () => undefined);

    if (Option.isNone(target)) return false;

    return yield* remindThreadMessage(userId, thread, target.value, until);
  });
}

export function remindInboxItem(
  db: MemberDatabase,
  itemId: string,
  until: Date | null,
  messageId: string | null = null,
  dueAt?: Date,
): InboxStoreEffect<(InboxMarked & { readonly unread: boolean }) | false> {
  const request = { db, itemId };

  return Effect.gen(function* () {
    if (Option.isNone(yield* findReachedItem(request))) return false;
    const thread: ThreadMessages = (message) => eq(message.itemId, itemId);

    const txid =
      until === null
        ? yield* clearThreadReminders(db.userId, thread, dueAt ?? null)
        : yield* remindedOn(db.userId, thread, until, messageId);

    if (txid === false) return false;
    const read = yield* findReaderUnread(request);

    return {
      ...(txid === undefined ? undefined : { txid }),
      unread: Option.isSome(read) && read.value.unread,
    };
  });
}

export function markInboxRead(
  db: MemberDatabase,
  workspaceId: string | undefined,
): InboxStoreEffect<InboxMarked & { readonly marked: number }> {
  return Effect.map(upsertAllRead({ db, workspaceId: workspaceId ?? null }), (marked) => {
    const [first] = marked;

    return first === undefined ? { marked: 0 } : { marked: marked.length, txid: first.txid };
  });
}

export function markUnreadAsksRead(
  db: MemberDatabase,
  workspaceId: string | undefined,
): InboxStoreEffect<ReadonlyArray<{ readonly txid: string }>> {
  return markAsksInThreads(
    db,
    and(
      workspaceId === undefined ? undefined : eq(inboxItem.organizationId, workspaceId),
      unreadFor(db.userId),
    ),
    ASK_MARK.READ,
  );
}

function reopenAskOrNone(itemId: string, messageId: string): InboxStoreEffect<void> {
  return Effect.gen(function* () {
    const opened = yield* standAsk({
      messageId,
      status: INBOX_ASK_STATUS.OPEN,
      withdrawnReason: null,
      withdrawnAt: null,
    });

    if (opened.length === 0) yield* holdAsk({ itemId, messageId: null });
  });
}

const withdrawAnswer = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    itemId: Schema.String,
    answerKey: Schema.String,
    openAsk: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, itemId, answerKey, openAsk, now }) =>
    db
      .updateInboxItems(
        {
          ...settlementColumns({
            status: INBOX_STATUS.OPEN,
            openAskMessageId: openAsk,
          }),
          updatedAt: now,
          touched: TOUCHED,
        },
        and(
          eq(inboxItem.id, itemId),
          eq(inboxItem.answerKey, answerKey),
          itemMovesTo(INBOX_STATUS.OPEN, [INBOX_STATUS.ANSWERED]),
        ),
      )
      .returning({ id: inboxItem.id }),
});

export function withdrawInboxAnswer(
  db: MemberDatabase,
  itemId: string,
  answerKey: string,
  receipt: InboxStoreEffect<void> = writeReceiptKept,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      const now = yield* DateTime.nowAsDate;
      const answering = yield* findAnsweringMessage({ itemId, clientKey: answerKey });
      const openAsk = Option.isSome(answering) ? answering.value.answers.ask : null;
      const withdrawn = yield* withdrawAnswer({ db, itemId, answerKey, openAsk, now });

      if (Option.isNone(withdrawn)) return Option.none();

      if (openAsk !== null) {
        yield* reopenAskOrNone(itemId, openAsk);
        yield* deleteMessage({ itemId, clientKey: answerKey });
      }

      yield* markItemRead({ db, itemId });
      yield* receipt;

      return Option.map(yield* findItem({ db, itemId }), (row) => storedItem(row, db.userId).item);
    }),
  );
}

export function closeInboxItemAsMember(
  db: MemberDatabase,
  itemId: string,
  revision: number,
  closeKey: string,
  note: {
    readonly text: string;
    readonly files: readonly AgentAttachment[];
    readonly id?: string | undefined;
    readonly kept?: boolean;
    readonly noticeHeld?: boolean;
  } = {
    text: "",
    files: [],
  },
): InboxFileWriteEffect<Option.Option<InboxItemWritten>> {
  return withAttachmentUploads(
    Effect.flatMap(memberFilesOf(note.files), (files) =>
      quietTasksArmedAround(
        itemId,
        closeAsMember(db, itemId, revision, closeKey, {
          text: note.text,
          files,
          id: note.id,
          kept: note.kept === true,
          noticeHeld: note.noticeHeld === true,
        }),
        (closed) => Option.some(closed.agentId),
      ),
    ),
  );
}

class CloseNoteTaken extends Data.TaggedError("CloseNoteTaken") {}

const CLOSE_UNTOLD = inArray(inboxItem.closeNotice, [CLOSE_NOTICE.HELD, CLOSE_NOTICE.TELLING]);

function closeNoticeDueAt(settledAt: Date): number {
  return settledAt.getTime() + Duration.toMillis(INBOX_UNDO_WINDOW);
}

function closeNoticeSettledAt(dueAt: number): Date {
  return new Date(dueAt - Duration.toMillis(INBOX_UNDO_WINDOW));
}

function closeAsMember(
  db: MemberDatabase,
  itemId: string,
  revision: number,
  closeKey: string,
  note: {
    readonly text: string;
    readonly files: readonly MessageFile[];
    readonly id?: string | undefined;
    readonly kept: boolean;
    readonly noticeHeld: boolean;
  },
): InboxStoreEffect<Option.Option<InboxItemWritten>> {
  const noted = note.kept || note.text !== "" || note.files.length > 0;
  const { id } = note;

  return transactionArmingDueChecks(
    Effect.gen(function* () {
      const now = yield* DateTime.nowAsDate;

      if (yield* keyTaken(itemId, closeKey)) return Option.none();

      const closed = yield* memberCloseItem({
        db,
        itemId,
        revision,
        closeKey,
        closeNotice: note.noticeHeld ? CLOSE_NOTICE.HELD : null,
        now,
      });

      if (Option.isNone(closed)) return Option.none();

      const kept =
        !noted ||
        (yield* keptMemberMessage({
          userId: db.userId,
          itemId,
          clientKey: closeKey,
          words: note.text,
          files: note.files,
          answers: null,
          now,
          id,
        }));

      if (!kept) return yield* new CloseNoteTaken();

      const withdrawn = yield* settleOpenAsks({
        itemId,
        except: null,
        status: INBOX_ASK_STATUS.WITHDRAWN,
        withdrawnReason: null,
        withdrawnAt: now.getTime(),
        withdrawnBy: db.userId,
      });

      yield* finishSettledAsksLater(withdrawn);

      if (note.noticeHeld) {
        yield* armDueCheck({
          kind: DUE_CHECK_KIND.INBOX_CLOSE_NOTICE,
          id: itemId,
          dueAt: closeNoticeDueAt(now),
        });
      }

      yield* markItemSettled({ db, itemId });
      yield* writeReceiptKept;
      const { txid } = closed.value;

      return Option.map(yield* findItem({ db, itemId }), (row) => ({
        ...storedItem(row, db.userId).item,
        txid,
      }));
    }),
  ).pipe(Effect.catchTag("CloseNoteTaken", () => Effect.succeedNone));
}

const claimCloseNotice = SqlSchema.findOneOption({
  Request: Schema.Struct({ itemId: Schema.String, settledAt: Schema.Date }),
  Result: Schema.Struct({
    agentId: Schema.String,
    closedBy: Schema.NullOr(Schema.String),
  }),
  execute: ({ itemId, settledAt }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({ closeNotice: CLOSE_NOTICE.TELLING })
        .where(and(eq(inboxItem.id, itemId), eq(inboxItem.settledAt, settledAt), CLOSE_UNTOLD))
        .returning({ agentId: inboxItem.agentId, closedBy: inboxItem.closedBy }),
    ),
});

export function claimedCloseNotice(itemId: string, dueAt: number) {
  return claimCloseNotice({ itemId, settledAt: closeNoticeSettledAt(dueAt) });
}

export function closeNoticeTold(itemId: string, dueAt: number): InboxStoreEffect<void> {
  return Effect.asVoid(
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({ closeNotice: CLOSE_NOTICE.TOLD })
        .where(
          and(
            eq(inboxItem.id, itemId),
            eq(inboxItem.settledAt, closeNoticeSettledAt(dueAt)),
            eq(inboxItem.closeNotice, CLOSE_NOTICE.TELLING),
          ),
        ),
    ),
  );
}

export function overdueCloseNotices(dueBy: number, limit: number) {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ id: inboxItem.id, settledAt: inboxItem.settledAt })
        .from(inboxItem)
        .where(and(CLOSE_UNTOLD, lte(inboxItem.settledAt, closeNoticeSettledAt(dueBy))))
        .orderBy(inboxItem.settledAt)
        .limit(limit),
    ),
    (rows) =>
      rows.flatMap(({ id, settledAt }) =>
        settledAt === null ? [] : [{ id, dueAt: closeNoticeDueAt(settledAt) }],
      ),
  );
}

const withdrawClose = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    itemId: Schema.String,
    closeKey: Schema.String,
    closedReason: Schema.NullOr(Schema.String),
    openAsk: Schema.NullOr(Schema.String),
    untold: Schema.Boolean,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, itemId, closeKey, closedReason, openAsk, untold, now }) =>
    db
      .updateInboxItems(
        {
          ...settlementColumns({
            status: INBOX_STATUS.OPEN,
            openAskMessageId: openAsk,
          }),
          updatedAt: now,
          touched: TOUCHED,
        },
        and(
          eq(inboxItem.id, itemId),
          eq(inboxItem.answerKey, closeKey),
          untold
            ? or(isNull(inboxItem.closeNotice), eq(inboxItem.closeNotice, CLOSE_NOTICE.HELD))
            : undefined,
          itemMovesTo(INBOX_STATUS.OPEN, [INBOX_STATUS.CLOSED]),
          closedReason === null
            ? isNull(inboxItem.closedReason)
            : eq(inboxItem.closedReason, closedReason),
        ),
      )
      .returning({ id: inboxItem.id }),
});

const findLatestAsk = SqlSchema.findOneOption({
  Request: Schema.Struct({ itemId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, ask: inboxReadAskSchema }),
  execute: ({ itemId }) =>
    Database.use((db) =>
      db
        .select({ id: inboxMessage.id, ask: inboxMessage.ask })
        .from(inboxMessage)
        .where(and(eq(inboxMessage.itemId, itemId), isNotNull(inboxMessage.ask)))
        .orderBy(desc(inboxMessage.createdAt), desc(inboxMessage.id))
        .limit(1),
    ),
});

function askTheCloseWithdrew(
  itemId: string,
  closedReason: string | null,
): InboxStoreEffect<string | null> {
  return Effect.map(findLatestAsk({ itemId }), (latest) =>
    Option.isSome(latest) &&
    latest.value.ask.status === INBOX_ASK_STATUS.WITHDRAWN &&
    latest.value.ask.withdrawnReason === (closedReason ?? undefined)
      ? latest.value.id
      : null,
  );
}

export function withdrawInboxClose(
  db: MemberDatabase,
  itemId: string,
  closeKey: string,
  receipt: InboxStoreEffect<void> = writeReceiptKept,
  closedReason: string | null = null,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      const now = yield* DateTime.nowAsDate;
      const openAsk = yield* askTheCloseWithdrew(itemId, closedReason);

      const withdrawn = yield* withdrawClose({
        db,
        itemId,
        closeKey,
        closedReason,
        openAsk,
        untold: true,
        now,
      });

      if (Option.isNone(withdrawn)) return Option.none();
      yield* deleteMessage({ itemId, clientKey: closeKey });

      if (openAsk !== null) yield* reopenAskOrNone(itemId, openAsk);
      yield* markItemRead({ db, itemId });
      yield* receipt;

      return Option.map(yield* findItem({ db, itemId }), (row) => storedItem(row, db.userId).item);
    }),
  );
}

const handOffItem = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    itemId: Schema.String,
    revision: Schema.Number,
    handOffKey: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ db, itemId, revision, handOffKey, now }) =>
    db
      .updateInboxItems(
        {
          ...settlementColumns({
            status: INBOX_STATUS.CLOSED,
            answerKey: handOffKey,
            closedBy: db.userId,
            closedReason: INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF,
            settledAt: now,
          }),
          updatedAt: now,
          touched: TOUCHED,
        },
        and(
          eq(inboxItem.id, itemId),
          openOnReader(db.userId),
          eq(inboxItem.revision, revision),
          itemMovesTo(INBOX_STATUS.CLOSED),
        ),
      )
      .returning({ id: inboxItem.id, txid: CURRENT_TXID }),
});

export function handOffInboxItem(
  db: MemberDatabase,
  itemId: string,
  revision: number,
  handOffKey: string,
): InboxStoreEffect<Option.Option<InboxItemWritten>> {
  const handOff = Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const handed = yield* handOffItem({ db, itemId, revision, handOffKey, now });

        if (Option.isNone(handed)) return Option.none();

        const withdrawn = yield* settleOpenAsks({
          itemId,
          except: null,
          status: INBOX_ASK_STATUS.WITHDRAWN,
          withdrawnReason: INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF,
          withdrawnAt: now.getTime(),
          withdrawnBy: db.userId,
        });

        yield* finishSettledAsksLater(withdrawn);
        yield* markItemRead({ db, itemId });
        yield* writeReceiptKept;
        const { txid } = handed.value;

        return Option.map(yield* findItem({ db, itemId }), (row) => ({
          ...storedItem(row, db.userId).item,
          txid,
        }));
      }),
    ),
  );

  return quietTasksArmedAround(itemId, handOff, (handed) => Option.some(handed.agentId));
}

export function withdrawInboxHandOff(
  db: MemberDatabase,
  itemId: string,
  handOffKey: string,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return withdrawInboxClose(
    db,
    itemId,
    handOffKey,
    writeReceiptUndone,
    INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF,
  );
}

function bytesOf(file: AgentAttachment): Uint8Array {
  return new Uint8Array(Buffer.from(file.data, "base64"));
}

interface AnswerWrite {
  readonly userId: string;
  readonly itemId: string;
  readonly answerKey: string;
  readonly words: string;
  readonly files: readonly MessageFile[];
  readonly askId: string;
  readonly answers: InboxAnswers;
  readonly now: Date;
  readonly id?: string | undefined;
  readonly slackAuthor?: InboxSlackAuthor | undefined;
}

interface MemberMessageWrite {
  readonly userId: string;
  readonly itemId: string;
  readonly clientKey: string;
  readonly words: string;
  readonly files: readonly MessageFile[];
  readonly answers: InboxAnswers | null;
  readonly now: Date;
  readonly id?: string | undefined;
  readonly slackAuthor?: InboxSlackAuthor | undefined;
}

function keepMemberMessage(write: MemberMessageWrite): InboxStoreEffect<void> {
  return Effect.flatMap(keptMemberMessage(write), (kept) =>
    kept ? Effect.void : Effect.die(new Error("a message took the key while it was written")),
  );
}

function keptMemberMessage(write: MemberMessageWrite): InboxStoreEffect<boolean> {
  return Effect.gen(function* () {
    const { itemId, now } = write;

    const written = yield* insertMessage({
      ...(write.id === undefined ? undefined : { id: write.id }),
      itemId,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      userId: write.userId,
      text: write.words,
      ask: null,
      answers: write.answers,
      addresseeId: null,
      clientKey: write.clientKey,
      ...(write.slackAuthor === undefined ? undefined : { slackAuthor: write.slackAuthor }),
      now,
    });

    if (Option.isNone(written)) return false;

    if (write.files.length === 0) return true;
    const scope = yield* itemScope({ itemId });
    yield* writeMessageFiles(
      write.files.map((file, position) => ({
        ...file,
        ...scope,
        itemId,
        messageId: written.value.id,
        position,
        now,
      })),
    );

    return true;
  });
}

function keepAnswer(write: AnswerWrite): InboxStoreEffect<void> {
  return Effect.andThen(
    Effect.flatMap(
      standAsk({
        messageId: write.askId,
        status: INBOX_ASK_STATUS.ANSWERED,
        withdrawnReason: null,
        withdrawnAt: null,
      }),
      finishSettledAsksLater,
    ),
    keepMemberMessage({ ...write, clientKey: write.answerKey }),
  );
}

function keyTaken(itemId: string, clientKey: string): InboxStoreEffect<boolean> {
  return Effect.map(findKeyedMessage({ itemId, clientKey }), Option.isSome);
}

export function acknowledgeInboxItem(
  db: MemberDatabase,
  itemId: string,
  revision: number,
  answerKey: string,
): InboxStoreEffect<Option.Option<InboxItemWritten>> {
  const nod = Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;

        if (yield* keyTaken(itemId, answerKey)) return Option.none();
        const nodded = yield* acknowledgeNotice({ db, itemId, revision, answerKey, now });

        if (Option.isNone(nodded)) return Option.none();
        yield* markItemRead({ db, itemId });
        yield* writeReceiptKept;
        const { txid } = nodded.value;

        return Option.map(yield* findItem({ db, itemId }), (row) => ({
          ...storedItem(row, db.userId).item,
          txid,
        }));
      }),
    ),
  );

  return quietTasksArmedAround(itemId, nod, (nodded) => Option.some(nodded.agentId));
}

export const INBOX_ASK_ANSWER = {
  TAKEN: "taken",
  REPEATED: "repeated",
  NOT_OPEN: "not-open",
  REFUSED: "refused",
} as const;

type InboxAskAnswer = (typeof INBOX_ASK_ANSWER)[keyof typeof INBOX_ASK_ANSWER];

const KEY_NAMES_ANOTHER_MESSAGE = "The key names another message of the thread.";

export type InboxAnswerRefusal = typeof inboxAnswersRefusal;

export interface InboxAskAnswered {
  readonly item: InboxItem;
  readonly outcome: InboxAskAnswer;
  readonly refusal?: string;
  readonly ask?: InboxAsk;
  readonly txid?: string;
}

export function answerInboxAsk(
  db: MemberDatabase,
  itemId: string,
  sent: {
    readonly answers: InboxAnswers;
    readonly text: string;
    readonly clientKey: string;
    readonly files?: readonly AgentAttachment[] | undefined;
    readonly id?: string | undefined;
    readonly slackAuthor?: InboxSlackAuthor | undefined;
  },
  refusalOf: InboxAnswerRefusal = inboxAnswersRefusal,
): InboxFileWriteEffect<Option.Option<InboxAskAnswered>> {
  return withAttachmentUploads(
    Effect.flatMap(memberFilesOf(sent.files ?? []), (files) =>
      quietTasksArmedAround(itemId, answerAsk(db, itemId, sent, files, refusalOf), (answered) =>
        answered.outcome === INBOX_ASK_ANSWER.TAKEN
          ? Option.some(answered.item.agentId)
          : Option.none(),
      ),
    ),
  );
}

const findItemAsk = SqlSchema.findOneOption({
  Request: Schema.Struct({ itemId: Schema.String, askId: Schema.String }),
  Result: Schema.Struct({ ask: inboxReadAskSchema }),
  execute: ({ itemId, askId }) =>
    Database.use((db) =>
      db
        .select({ ask: inboxMessage.ask })
        .from(inboxMessage)
        .where(and(eq(inboxMessage.itemId, itemId), eq(inboxMessage.id, askId))),
    ),
});

const findAskAlias = SqlSchema.findOneOption({
  Request: Schema.Struct({ ask: Schema.String }),
  Result: Schema.Struct({ messageId: Schema.String }),
  execute: ({ ask }) =>
    Database.use((db) =>
      db
        .select({ messageId: inboxMessageAlias.messageId })
        .from(inboxMessageAlias)
        .where(eq(inboxMessageAlias.twinId, ask)),
    ),
});

export function readOpenAsk(
  db: MemberDatabase,
  itemId: string,
): InboxStoreEffect<Option.Option<{ readonly id: string; readonly ask: InboxAsk }>> {
  return Effect.map(
    findOpenAsk({ db, itemId }),
    Option.flatMap(({ id, ask }) =>
      Option.map(Option.fromUndefinedOr(knownAsk(ask)), (known) => ({ id, ask: known })),
    ),
  );
}

export function askOfAlias(ask: string): InboxStoreEffect<string> {
  if (!isUuid(ask)) return Effect.succeed(ask);

  return Effect.map(
    findAskAlias({ ask }),
    Option.match({ onNone: () => ask, onSome: (alias) => alias.messageId }),
  );
}

function answerAsk(
  db: MemberDatabase,
  itemId: string,
  asked: {
    readonly answers: InboxAnswers;
    readonly text: string;
    readonly clientKey: string;
    readonly files?: readonly AgentAttachment[] | undefined;
    readonly id?: string | undefined;
    readonly slackAuthor?: InboxSlackAuthor | undefined;
  },
  files: readonly MessageFile[],
  refusalOf: InboxAnswerRefusal,
): InboxStoreEffect<Option.Option<InboxAskAnswered>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const named = yield* askOfAlias(asked.answers.ask);
        const sent = { ...asked, answers: { ...asked.answers, ask: named } };
        const found = yield* findItem({ db, itemId });

        if (Option.isNone(found)) return Option.none();

        const standing = (outcome: InboxAskAnswer, refusal?: string) =>
          Option.some({
            item: storedItem(found.value, db.userId).item,
            outcome,
            ...(refusal === undefined ? undefined : { refusal }),
          });

        const keyed = yield* findKeyedMessage({ itemId, clientKey: sent.clientKey });

        if (Option.isSome(keyed)) {
          const resent =
            found.value.answerKey === sent.clientKey &&
            sameAnswers(keyed.value.answers, sent.answers) &&
            sameMessage(keyed.value, {
              userId: db.userId,
              text: sent.text,
              files,
            });

          if (!resent) return standing(INBOX_ASK_ANSWER.REFUSED, KEY_NAMES_ANOTHER_MESSAGE);
          const repeated = yield* findItemAsk({ itemId, askId: sent.answers.ask });
          const ask = Option.isSome(repeated) ? knownAsk(repeated.value.ask) : undefined;

          return Option.map(standing(INBOX_ASK_ANSWER.REPEATED), (standingAnswer) =>
            ask === undefined ? standingAnswer : { ...standingAnswer, ask },
          );
        }

        if (found.value.answerKey === sent.clientKey) {
          return standing(INBOX_ASK_ANSWER.REFUSED, KEY_NAMES_ANOTHER_MESSAGE);
        }

        const asking = yield* findOpenAsk({ db, itemId });

        if (Option.isNone(asking) || asking.value.id !== sent.answers.ask) {
          return standing(INBOX_ASK_ANSWER.NOT_OPEN);
        }

        const ask = knownAsk(asking.value.ask);

        const refusal =
          ask === undefined
            ? "The ask is one this version does not know."
            : refusalOf(ask, sent.answers, sent.text, sent.files ?? []);

        if (refusal !== undefined) return standing(INBOX_ASK_ANSWER.REFUSED, refusal);
        const now = yield* DateTime.nowAsDate;

        const answered = yield* answerItem({
          db,
          itemId,
          revision: found.value.revision,
          askId: asking.value.id,
          answerKey: sent.clientKey,
          now,
        });

        if (Option.isNone(answered)) return standing(INBOX_ASK_ANSWER.NOT_OPEN);
        yield* markItemSettled({ db, itemId });
        yield* keepAnswer({
          userId: db.userId,
          itemId,
          answerKey: sent.clientKey,
          words: sent.text,
          files,
          askId: asking.value.id,
          answers: sent.answers,
          now,
          id: sent.id,
          slackAuthor: sent.slackAuthor,
        });
        const item = yield* itemAsWritten(db.userId, itemId, db.userId);

        return Option.some({
          item,
          outcome: INBOX_ASK_ANSWER.TAKEN,
          txid: answered.value.txid,
          ...(ask === undefined ? undefined : { ask }),
        });
      }),
    ),
  );
}

type InboxMessageWriter =
  | {
      readonly author: typeof INBOX_MESSAGE_AUTHOR.MEMBER;
      readonly userId: string;
      readonly clientKey: string;
      readonly revision?: number | undefined;
      readonly id?: string | undefined;
    }
  | {
      readonly author: typeof INBOX_MESSAGE_AUTHOR.AGENT;
      readonly addresseeId: string | null;
      readonly clientKey: string | null;
    };

export const INBOX_MESSAGE_OUTCOME = {
  WRITTEN: "written",
  REPEATED: "repeated",
  KEY_REUSED: "key-reused",
} as const;

type InboxMessageOutcome = (typeof INBOX_MESSAGE_OUTCOME)[keyof typeof INBOX_MESSAGE_OUTCOME];

export interface InboxMessageWritten {
  readonly item: InboxItem;
  readonly outcome: InboxMessageOutcome;
  readonly txid?: string;
}

const KeyedMessageSchema = Schema.Struct({
  userId: Schema.NullOr(Schema.String),
  text: Schema.String,
  files: Schema.Array(Schema.Struct({ name: Schema.String, mediaType: Schema.String })),
  answers: Schema.NullOr(inboxAnswersSchema),
});

const findKeyedMessage = SqlSchema.findOneOption({
  Request: Schema.Struct({ itemId: Schema.String, clientKey: Schema.String }),
  Result: KeyedMessageSchema,
  execute: ({ itemId, clientKey }) =>
    Database.use((db) =>
      db
        .select({
          userId: inboxMessage.userId,
          text: inboxMessage.text,
          files: sql<unknown>`(select coalesce(jsonb_agg(jsonb_build_object('name', ${attachment.name}, 'mediaType', ${attachment.contentType}) order by ${attachment.position}), '[]'::jsonb) from ${attachment} where ${attachment.inboxMessageId} = ${MESSAGE.id})`,
          answers: inboxMessage.answers,
        })
        .from(inboxMessage)
        .where(and(eq(inboxMessage.itemId, itemId), eq(inboxMessage.clientKey, clientKey))),
    ),
});

export function readKeyedAnswers(
  itemId: string,
  clientKey: string,
): InboxStoreEffect<Option.Option<InboxAnswers>> {
  return Effect.map(
    findKeyedMessage({ itemId, clientKey }),
    Option.flatMap(({ answers }) => Option.fromNullishOr(answers)),
  );
}

function sameList<T>(
  standing: readonly T[] | undefined,
  sent: readonly T[] | undefined,
  same: (left: T, right: T) => boolean = (left, right) => left === right,
): boolean {
  const left = standing ?? [];
  const right = sent ?? [];

  return (
    left.length === right.length &&
    left.every((each, at) => {
      const other = right[at];

      return other !== undefined && same(each, other);
    })
  );
}

function sameAnswers(standing: InboxAnswers | null, sent: InboxAnswers): boolean {
  return (
    standing !== null &&
    standing.ask === sent.ask &&
    standing.reply === sent.reply &&
    sameList(standing.choices, sent.choices) &&
    sameList(standing.steps, sent.steps) &&
    sameList(
      standing.values,
      sent.values,
      (left, right) => left.label === right.label && left.value === right.value,
    )
  );
}

function sameMessage(
  standing: typeof KeyedMessageSchema.Type,
  sent: {
    readonly userId: string;
    readonly text: string;
    readonly files: readonly Pick<MessageFile, "name" | "contentType">[];
  },
): boolean {
  return (
    standing.userId === sent.userId &&
    standing.text === sent.text &&
    standing.files.length === sent.files.length &&
    standing.files.every(
      (file, at) =>
        file.name === sent.files[at]?.name && file.mediaType === sent.files[at].contentType,
    )
  );
}

const ASK_MESSAGE = alias(inboxMessage, "ask_message");

const OwnMessageSchema = Schema.Struct({
  name: Schema.NullOr(Schema.String),
  text: Schema.String,
  answers: Schema.NullOr(inboxAnswersSchema),
  ask: Schema.NullOr(inboxReadAskSchema),
  itemId: Schema.String,
  clientKey: Schema.NullOr(Schema.String),
  createdAt: InstantColumnSchema,
  title: Schema.String,
  key: Schema.String,
  chatId: Schema.NullOr(Schema.String),
  threadRoot: Schema.NullOr(Schema.String),
  editedAt: Schema.NullOr(InstantColumnSchema),
  files: Schema.Array(FileRowSchema),
});

const findOwnMessage = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentId: Schema.String,
    messageId: Schema.String,
  }),
  Result: OwnMessageSchema,
  execute: ({ db, agentId, messageId }) =>
    db
      .selectInboxItems(
        {
          name: user.name,
          text: inboxMessage.text,
          answers: inboxMessage.answers,
          ask: ASK_MESSAGE.ask,
          itemId: inboxItem.id,
          clientKey: inboxMessage.clientKey,
          createdAt: inboxMessage.createdAt,
          title: inboxItem.title,
          key: inboxItem.key,
          chatId: inboxMessage.chatId,
          threadRoot: inboxMessage.threadRoot,
          editedAt: inboxMessage.editedAt,
          files: sql<unknown>`${MESSAGE_FILES}`,
        },
        and(
          eq(inboxMessage.id, messageId),
          eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
          eq(inboxMessage.userId, db.userId),
          isNull(inboxMessage.slackAuthor),
          eq(inboxItem.agentId, agentId),
        ),
      )
      .innerJoin(inboxMessage, eq(inboxItem.id, inboxMessage.itemId))
      .leftJoin(user, eq(user.id, inboxMessage.userId))
      .leftJoin(
        ASK_MESSAGE,
        and(
          eq(ASK_MESSAGE.itemId, inboxMessage.itemId),
          eq(sql`${ASK_MESSAGE.id}::text`, sql`${inboxMessage.answers} ->> 'ask'`),
        ),
      )
      .for("update", { of: inboxMessage }),
});

const findChatAnswers = SqlSchema.findAll({
  Request: Schema.Struct({
    db: ScopedDatabaseSchema,
    agentId: Schema.String,
    messageIds: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({
    id: Schema.String,
    key: Schema.String,
    answers: inboxAnswersSchema,
    ask: Schema.NullOr(inboxReadAskSchema),
  }),
  execute: ({ db, agentId, messageIds }) =>
    db
      .selectInboxItems(
        {
          id: inboxMessage.id,
          key: inboxItem.key,
          answers: inboxMessage.answers,
          ask: ASK_MESSAGE.ask,
        },
        and(
          inArray(inboxMessage.id, messageIds),
          isNotNull(inboxMessage.answers),
          eq(inboxItem.agentId, agentId),
        ),
      )
      .innerJoin(inboxMessage, eq(inboxItem.id, inboxMessage.itemId))
      .leftJoin(
        ASK_MESSAGE,
        and(
          eq(ASK_MESSAGE.itemId, inboxMessage.itemId),
          eq(sql`${ASK_MESSAGE.id}::text`, sql`${inboxMessage.answers} ->> 'ask'`),
        ),
      ),
});

export interface ChatAnswer {
  readonly key: string;
  readonly ask: InboxAsk | undefined;
  readonly answers: InboxAnswers;
}

export function readChatAnswers(
  db: ScopedDatabase,
  agentId: string,
  messageIds: readonly string[],
): InboxStoreEffect<ReadonlyMap<string, ChatAnswer>> {
  if (messageIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findChatAnswers({ db, agentId, messageIds }),
    (rows) =>
      new Map(
        rows.map((row) => [
          row.id,
          {
            key: row.key,
            ask: row.ask === null ? undefined : knownAsk(row.ask),
            answers: row.answers,
          },
        ]),
      ),
  );
}

const findThreadLines = SqlSchema.findAll({
  Request: Schema.Struct({
    db: ScopedDatabaseSchema,
    agentId: Schema.String,
    itemId: Schema.String,
  }),
  Result: Schema.Struct({
    key: Schema.String,
    clientKey: Schema.NullOr(Schema.String),
    answers: Schema.NullOr(inboxAnswersSchema),
    ask: Schema.NullOr(inboxReadAskSchema),
  }),
  execute: ({ db, agentId, itemId }) =>
    db
      .selectInboxItems(
        {
          key: inboxItem.key,
          clientKey: inboxMessage.clientKey,
          answers: inboxMessage.answers,
          ask: ASK_MESSAGE.ask,
        },
        and(eq(inboxItem.id, itemId), eq(inboxItem.agentId, agentId)),
      )
      .innerJoin(inboxMessage, eq(inboxItem.id, inboxMessage.itemId))
      .leftJoin(
        ASK_MESSAGE,
        and(
          eq(ASK_MESSAGE.itemId, inboxMessage.itemId),
          eq(sql`${ASK_MESSAGE.id}::text`, sql`${inboxMessage.answers} ->> 'ask'`),
        ),
      ),
});

export interface ThreadLineRead {
  readonly key: string;
  readonly answer: ChatAnswer | undefined;
}

export function readThreadLine(
  db: ScopedDatabase,
  agentId: string,
  line: { readonly itemId: string; readonly lineId: string },
): InboxStoreEffect<Option.Option<ThreadLineRead>> {
  return Effect.map(findThreadLines({ db, agentId, itemId: line.itemId }), (rows) => {
    const row = rows.find(
      ({ clientKey }) => clientKey !== null && sentLineId(clientKey) === line.lineId,
    );

    if (row === undefined) return Option.none();
    const { key, answers } = row;
    const ask = row.ask === null ? undefined : knownAsk(row.ask);

    return Option.some({ key, answer: answers === null ? undefined : { key, ask, answers } });
  });
}

const MessageEditSchema = Schema.Struct({
  text: Schema.String,
  answers: Schema.NullOr(inboxAnswersSchema),
});

type InboxMessageEdit = typeof MessageEditSchema.Type;

const writeMessageEdit = SqlSchema.void({
  Request: Schema.Struct({
    messageId: Schema.String,
    edit: MessageEditSchema,
    editedAt: Schema.NullOr(Schema.Date),
  }),
  execute: ({ messageId, edit, editedAt }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({ ...edit, editedAt })
        .where(eq(inboxMessage.id, messageId)),
    ),
});

const undoMessageEdit = SqlSchema.findAll({
  Result: Schema.Struct({ id: Schema.String }),
  Request: Schema.Struct({
    messageId: Schema.String,
    edit: MessageEditSchema,
    editedAt: Schema.NullOr(Schema.Date),
    undone: Schema.Date,
  }),
  execute: ({ messageId, edit, editedAt, undone }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({ ...edit, editedAt })
        .where(and(eq(inboxMessage.id, messageId), eq(inboxMessage.editedAt, undone)))
        .returning({ id: inboxMessage.id }),
    ),
});

export const INBOX_MESSAGE_EDIT = {
  CHANGED: "changed",
  SAME: "same",
  REFUSED: "refused",
} as const;

interface ResolveEdited {
  readonly userId: string;
  readonly itemId: string;
  readonly askId: string;
  readonly closeKey: string;
  readonly at: Date;
}

export interface InboxMessageEdited {
  readonly outcome: typeof INBOX_MESSAGE_EDIT.CHANGED;
  readonly resolve: ResolveEdited | undefined;
  readonly messageId: string;
  readonly before: InboxMessageEdit & { readonly editedAt: Date | null };
  readonly after: InboxMessageEdit;
  readonly editedAt: Date;
  readonly ask: InboxAsk | undefined;
  readonly name: string;
  readonly title: string;
  readonly key: string;
  readonly chatId: string | null;
  readonly threadRoot: string | null;
}

export type InboxMessageEditOutcome =
  | InboxMessageEdited
  | { readonly outcome: typeof INBOX_MESSAGE_EDIT.SAME }
  | { readonly outcome: typeof INBOX_MESSAGE_EDIT.REFUSED; readonly refusal: string };

function editRefusal(
  row: typeof OwnMessageSchema.Type,
  ask: InboxAsk | undefined,
  text: string,
  answers: InboxAnswers | undefined,
): string | undefined {
  const files = row.files.map((file) => inboxFileOfRow(file));

  if (answers !== undefined && row.answers !== null && row.answers.ask !== answers.ask) {
    return "An answer stays on the ask it answered.";
  }

  const standing = answers ?? row.answers;

  if (standing === null) {
    return text === "" && files.length === 0 ? "A reply needs words or a file." : undefined;
  }

  return ask === undefined
    ? "The ask is one this version does not know."
    : inboxAnswersRefusal(ask, standing, text, files);
}

function resolvedAskOf(
  userId: string,
  row: typeof OwnMessageSchema.Type,
  askId: string,
): InboxStoreEffect<Option.Option<{ readonly ask: InboxAsk; readonly resolve: ResolveEdited }>> {
  const { itemId, clientKey, createdAt: at } = row;

  if (clientKey === null) return Effect.succeedNone;

  return Effect.map(
    findItemAsk({ itemId, askId }),
    Option.flatMap(({ ask: standing }) => {
      const ask = knownAsk(standing);

      const resolvedHere =
        standing.status === INBOX_ASK_STATUS.WITHDRAWN &&
        standing.withdrawnReason === undefined &&
        standing.withdrawnBy === userId &&
        standing.withdrawnAt === at.getTime();

      return ask !== undefined && resolvedHere
        ? Option.some({ ask, resolve: { userId, itemId, askId, closeKey: clientKey, at } })
        : Option.none();
    }),
  );
}

function settleAskAgain(
  messageId: string,
  standing: typeof AskStandingSchema.Type,
): InboxStoreEffect<void> {
  return Effect.andThen(
    standAsk({
      messageId,
      status: INBOX_ASK_STATUS.OPEN,
      withdrawnReason: null,
      withdrawnAt: null,
    }),
    Effect.asVoid(standAsk({ messageId, ...standing })),
  );
}

function answerResolved(resolve: ResolveEdited, now: Date): InboxStoreEffect<void> {
  const { userId, itemId, askId, closeKey } = resolve;

  return Effect.gen(function* () {
    const db = yield* memberDb(userId);
    yield* settleAskAgain(askId, {
      status: INBOX_ASK_STATUS.ANSWERED,
      withdrawnReason: null,
      withdrawnAt: null,
    });

    const reopened = yield* withdrawClose({
      db,
      itemId,
      closeKey,
      closedReason: null,
      untold: false,
      openAsk: askId,
      now,
    });

    if (Option.isNone(reopened)) return;
    const { revision } = yield* itemAsWritten(userId, itemId);
    yield* answerItem({
      db,
      itemId,
      revision,
      askId,
      answerKey: closeKey,
      now,
    });
  });
}

function resolveAgain(resolve: ResolveEdited, now: Date): InboxStoreEffect<void> {
  const { userId, itemId, askId, closeKey, at } = resolve;

  return Effect.gen(function* () {
    const db = yield* memberDb(userId);
    yield* settleAskAgain(askId, {
      status: INBOX_ASK_STATUS.WITHDRAWN,
      withdrawnReason: null,
      withdrawnAt: at.getTime(),
      withdrawnBy: userId,
    });

    const reopened = yield* withdrawAnswer({
      db,
      itemId,
      answerKey: closeKey,
      openAsk: askId,
      now,
    });

    if (Option.isNone(reopened)) return;
    const { revision } = yield* itemAsWritten(userId, itemId);
    yield* memberCloseItem({
      db,
      itemId,
      revision,
      closeKey,
      closeNotice: null,
      now: at,
    });
  });
}

export function editInboxMessage(
  db: MemberDatabase,
  edit: {
    readonly agentId: string;
    readonly messageId: string;
    readonly text: string;
    readonly answers?: InboxAnswers | undefined;
  },
): InboxStoreEffect<Option.Option<InboxMessageEditOutcome>> {
  const { agentId, messageId, text, answers } = edit;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const found = yield* findOwnMessage({ db, agentId, messageId });

        if (Option.isNone(found)) return Option.none();
        const row = found.value;

        const resolved =
          answers !== undefined && row.answers === null
            ? Option.getOrUndefined(yield* resolvedAskOf(db.userId, row, answers.ask))
            : undefined;

        const ask = resolved?.ask ?? (row.ask === null ? undefined : knownAsk(row.ask));
        const refusal = editRefusal(row, ask, text, answers);

        if (refusal !== undefined) {
          return Option.some({ outcome: INBOX_MESSAGE_EDIT.REFUSED, refusal } as const);
        }

        const repicked =
          answers !== undefined && (row.answers === null || !sameAnswers(row.answers, answers));

        if (!repicked && row.text === text) {
          return Option.some({ outcome: INBOX_MESSAGE_EDIT.SAME } as const);
        }

        const now = yield* DateTime.nowAsDate;
        const was = { text: row.text, answers: row.answers };

        const after = { text, answers: repicked ? answers : row.answers };

        yield* keepInboxMessageVersions(eq(inboxMessage.id, messageId), after.text, now);
        yield* writeMessageEdit({ messageId, edit: after, editedAt: now });

        if (resolved !== undefined) yield* answerResolved(resolved.resolve, now);

        return Option.some({
          outcome: INBOX_MESSAGE_EDIT.CHANGED,
          resolve: resolved?.resolve,
          messageId,
          before: { ...was, editedAt: row.editedAt },
          after,
          editedAt: now,
          ask,
          name: row.name ?? "",
          title: row.title,
          key: row.key,
          chatId: row.chatId,
          threadRoot: row.threadRoot,
        } as const);
      }),
    ),
  );
}

export function undoInboxMessageEdit(edited: InboxMessageEdited): InboxStoreEffect<void> {
  const { messageId, before, editedAt: undone, resolve } = edited;
  const { editedAt, ...edit } = before;

  return inTransaction(
    Effect.flatMap(undoMessageEdit({ messageId, edit, editedAt, undone }), (undid) =>
      undid.length === 0
        ? Effect.void
        : Effect.andThen(
            dropInboxMessageVersion({ messageId, replacedAt: undone }),
            resolve === undefined ? Effect.void : resolveAgain(resolve, undone),
          ),
    ),
  );
}

function wroteMessage(
  itemId: string,
  messageId: string,
  files: readonly MessageFile[],
  member:
    | Extract<InboxMessageWriter, { readonly author: typeof INBOX_MESSAGE_AUTHOR.MEMBER }>
    | undefined,
  now: Date,
): InboxStoreEffect<string | undefined> {
  return Effect.gen(function* () {
    const scope = yield* itemScope({ itemId });
    yield* writeMessageFiles(
      files.map((file, position) => ({ ...scope, itemId, messageId, ...file, position, now })),
    );
    const touched = yield* touchItem({ itemId, now });

    if (member !== undefined) {
      const { userId, clientKey: answerKey, revision } = member;
      const db = yield* memberDb(userId);
      yield* markItemRead({ db, itemId });

      if (revision !== undefined) {
        yield* acknowledgeNotice({ db, itemId, revision, answerKey, now });
      }
    }

    return Option.getOrUndefined(touched)?.txid;
  });
}

function writeInboxMessage(
  readerId: string,
  itemId: string,
  writer: InboxMessageWriter,
  text: string,
  files: readonly MessageFile[],
): InboxStoreEffect<Option.Option<InboxMessageWritten>> {
  const member = writer.author === INBOX_MESSAGE_AUTHOR.MEMBER ? writer : undefined;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;

        const written = yield* insertMessage({
          ...(member?.id === undefined ? undefined : { id: member.id }),
          itemId,
          author: writer.author,
          userId: member?.userId ?? null,
          text,
          ask: null,
          answers: null,
          addresseeId: writer.author === INBOX_MESSAGE_AUTHOR.AGENT ? writer.addresseeId : null,
          clientKey: writer.clientKey,
          now,
        });

        const txid = yield* Option.match(written, {
          onNone: () => Effect.succeed(undefined),
          onSome: (message) => wroteMessage(itemId, message.id, files, member, now),
        });

        const outcome = Option.isSome(written)
          ? INBOX_MESSAGE_OUTCOME.WRITTEN
          : yield* repeatOutcome(itemId, member, text, files);

        const found = yield* findItemOf({ readerId, itemId });

        return Option.map(found, (row) => ({
          item: storedItem(row, member?.userId).item,
          outcome,
          ...(txid === undefined ? undefined : { txid }),
        }));
      }),
    ),
  );
}

function repeatOutcome(
  itemId: string,
  member: { readonly userId: string; readonly clientKey: string } | undefined,
  text: string,
  files: readonly MessageFile[],
): InboxStoreEffect<InboxMessageOutcome> {
  if (member === undefined) return Effect.succeed(INBOX_MESSAGE_OUTCOME.KEY_REUSED);

  return Effect.map(findKeyedMessage({ itemId, clientKey: member.clientKey }), (standing) =>
    Option.isSome(standing) && sameMessage(standing.value, { userId: member.userId, text, files })
      ? INBOX_MESSAGE_OUTCOME.REPEATED
      : INBOX_MESSAGE_OUTCOME.KEY_REUSED,
  );
}

const findMessageHolder = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.String }),
  Result: Schema.Struct({
    itemId: Schema.NullOr(Schema.String),
    userId: Schema.NullOr(Schema.String),
    clientKey: Schema.NullOr(Schema.String),
  }),
  execute: ({ id }) =>
    Database.use((db) =>
      db
        .select({
          itemId: inboxMessage.itemId,
          userId: inboxMessage.userId,
          clientKey: inboxMessage.clientKey,
        })
        .from(inboxMessage)
        .where(eq(inboxMessage.id, id)),
    ),
});

export function readInboxMessageHolder(id: string): InboxStoreEffect<
  Option.Option<{
    readonly itemId: string | null;
    readonly userId: string | null;
    readonly clientKey: string | null;
  }>
> {
  return findMessageHolder({ id });
}

export function postInboxMessage(
  db: MemberDatabase,
  itemId: string,
  message: {
    readonly text: string;
    readonly clientKey: string;
    readonly files?: readonly AgentAttachment[] | undefined;
    readonly revision?: number | undefined;
    readonly id?: string | undefined;
  },
): InboxFileWriteEffect<Option.Option<InboxMessageWritten>> {
  const { clientKey, revision, id } = message;

  return withAttachmentUploads(
    Effect.gen(function* () {
      const found = yield* findItem({ db, itemId });

      if (Option.isNone(found)) return Option.none();
      const files = yield* memberFilesOf(message.files ?? []);

      return yield* writeInboxMessage(
        db.userId,
        itemId,
        { author: INBOX_MESSAGE_AUTHOR.MEMBER, userId: db.userId, clientKey, revision, id },
        message.text,
        files,
      );
    }),
  );
}

const KEY_STEM_CHARS = INBOX_BOUNDS.MAX_KEY_CHARS - 8;

const KEY_STEM_FALLBACK = "thread";

function keyStem(title: string): string {
  const stem = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .slice(0, KEY_STEM_CHARS)
    .replace(/^-+|-+$/gu, "");

  return stem === "" ? KEY_STEM_FALLBACK : stem;
}

function freeKey(stem: string, taken: ReadonlySet<string>): string {
  if (!taken.has(stem)) return stem;
  let next = 2;

  while (taken.has(`${stem}-${next}`)) next += 1;

  return `${stem}-${next}`;
}

const findStemKeys = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String, stem: Schema.String }),
  Result: Schema.Struct({ key: Schema.String }),
  execute: ({ agentId, stem }) =>
    Database.use((db) =>
      db
        .select({ key: inboxItem.key })
        .from(inboxItem)
        .where(
          and(
            eq(inboxItem.agentId, agentId),
            or(eq(inboxItem.key, stem), like(inboxItem.key, `${stem}-%`)),
          ),
        ),
    ),
});

const findReachedAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, agentId }) => db.selectAgents({ id: agentTable.id }, eq(agentTable.id, agentId)),
});

const findStartedThread = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    clientKey: Schema.String,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, clientKey }) =>
    Database.use((db) =>
      db
        .select({ id: inboxItem.id })
        .from(inboxItem)
        .innerJoin(inboxMessage, eq(inboxMessage.itemId, inboxItem.id))
        .where(
          and(
            eq(inboxItem.agentId, agentId),
            eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
            eq(inboxMessage.userId, userId),
            eq(inboxMessage.clientKey, clientKey),
            eq(inboxMessage.createdAt, inboxItem.postedAt),
          ),
        )
        .limit(1),
    ),
});

const insertStartedItem = SqlSchema.findOne({
  Request: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    organizationId: Schema.String,
    agentId: Schema.String,
    key: Schema.String,
    title: Schema.String,
    memberId: Schema.String,
    clientKey: Schema.String,
    now: Schema.Date,
    id: Schema.optionalKey(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ memberId, clientKey, now, ...item }) =>
    Database.use((db) =>
      db
        .insert(inboxItem)
        .values({
          ...item,
          revision: 1,
          version: INBOX_WIRE_VERSION,
          needsReply: false,
          ...settlementColumns({
            status: INBOX_STATUS.ANSWERED,
            answerKey: clientKey,
            answeredBy: memberId,
            settledAt: now,
          }),
          postedAt: now,
          updatedAt: now,
        })
        .returning({ id: inboxItem.id }),
    ),
});

const deleteStartedItem = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, clientKey: Schema.String }),
  execute: ({ itemId, clientKey }) =>
    Database.use((db) => {
      const first = db
        .select({ one: inboxMessage.id })
        .from(inboxMessage)
        .where(and(eq(inboxMessage.itemId, itemId), eq(inboxMessage.clientKey, clientKey)));

      const other = db
        .select({ one: inboxMessage.id })
        .from(inboxMessage)
        .where(
          and(
            eq(inboxMessage.itemId, itemId),
            or(isNull(inboxMessage.clientKey), ne(inboxMessage.clientKey, clientKey)),
          ),
        );

      return db
        .delete(inboxItem)
        .where(and(eq(inboxItem.id, itemId), exists(first), notExists(other)));
    }),
});

export function startInboxThread(
  db: MemberDatabase,
  agent: InboxAgent,
  thread: {
    readonly title: string;
    readonly text: string;
    readonly clientKey: string;
    readonly files?: readonly AgentAttachment[] | undefined;
    readonly id?: string | undefined;
  },
): InboxFileWriteEffect<Option.Option<InboxMessageWritten>> {
  return withAttachmentUploads(
    Effect.flatMap(memberFilesOf(thread.files ?? []), (files) =>
      startThread(db, agent, thread, files),
    ),
  );
}

function startThread(
  db: MemberDatabase,
  agent: InboxAgent,
  thread: {
    readonly title: string;
    readonly text: string;
    readonly clientKey: string;
    readonly id?: string | undefined;
  },
  files: readonly MessageFile[],
): InboxStoreEffect<Option.Option<InboxMessageWritten>> {
  const { title, text, clientKey, id } = thread;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const reached = yield* findReachedAgent({ db, agentId: agent.agentId });

        if (Option.isNone(reached)) return Option.none();
        const locked = yield* lockAgent(agent);

        if (Option.isNone(locked)) return Option.none();

        const started = yield* findStartedThread({
          userId: db.userId,
          agentId: agent.agentId,
          clientKey,
        });

        if (Option.isSome(started)) {
          const item = yield* itemAsWritten(db.userId, started.value.id, db.userId);
          const first = yield* findKeyedMessage({ itemId: item.id, clientKey });

          const same =
            Option.isSome(first) && sameMessage(first.value, { userId: db.userId, text, files });

          const outcome = same ? INBOX_MESSAGE_OUTCOME.REPEATED : INBOX_MESSAGE_OUTCOME.KEY_REUSED;

          return Option.some({ item, outcome });
        }

        const stem = keyStem(title);
        const taken = yield* findStemKeys({ agentId: agent.agentId, stem });
        const key = freeKey(stem, new Set(taken.map((row) => row.key)));
        const now = yield* DateTime.nowAsDate;
        const { organizationId } = locked.value;

        const { id: itemId } = yield* insertStartedItem({
          ...agent,
          organizationId,
          key,
          title,
          memberId: db.userId,
          clientKey,
          now,
          ...(id === undefined ? undefined : { id }),
        }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

        const message = yield* writtenMessage({
          itemId,
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          userId: db.userId,
          text,
          ask: null,
          answers: null,
          addresseeId: null,
          clientKey,
          now,
        });

        yield* writeMessageFiles(
          files.map((file, position) => ({
            userId: agent.userId,
            taskId: agent.taskId,
            organizationId,
            itemId,
            messageId: message.id,
            ...file,
            position,
            now,
          })),
        );
        yield* markItemRead({ db, itemId });
        const item = yield* itemAsWritten(db.userId, itemId, db.userId);

        return Option.some({ item, outcome: INBOX_MESSAGE_OUTCOME.WRITTEN });
      }),
    ),
  );
}

const retitleItem = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, standing: Schema.String, title: Schema.String }),
  execute: ({ itemId, standing, title }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({ title, revision: sql`${inboxItem.revision} + 1`, touched: TOUCHED })
        .where(and(eq(inboxItem.id, itemId), eq(inboxItem.title, standing))),
    ),
});

export function retitleInboxThread(
  itemId: string,
  standing: string,
  title: string,
): InboxStoreEffect<void> {
  return title === standing ? Effect.void : retitleItem({ itemId, standing, title });
}

const findThreadHolder = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.String }),
  Result: Schema.Struct({
    agentId: Schema.String,
    userId: Schema.NullOr(Schema.String),
    clientKey: Schema.NullOr(Schema.String),
  }),
  execute: ({ id }) =>
    Database.use((db) =>
      db
        .select({
          agentId: inboxItem.agentId,
          userId: inboxMessage.userId,
          clientKey: inboxMessage.clientKey,
        })
        .from(inboxItem)
        .leftJoin(
          inboxMessage,
          and(
            eq(inboxMessage.itemId, inboxItem.id),
            eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
            eq(inboxMessage.createdAt, inboxItem.postedAt),
            eq(inboxMessage.clientKey, id),
          ),
        )
        .where(eq(inboxItem.id, id))
        .limit(1),
    ),
});

export function readInboxThreadHolder(id: string): InboxStoreEffect<
  Option.Option<{
    readonly agentId: string;
    readonly userId: string | null;
    readonly clientKey: string | null;
  }>
> {
  return findThreadHolder({ id });
}

export function withdrawInboxThread(
  db: MemberDatabase,
  itemId: string,
  clientKey: string,
): InboxStoreEffect<void> {
  return Effect.flatMap(findItem({ db, itemId }), (found) =>
    Option.isNone(found)
      ? Effect.void
      : Effect.andThen(
          deleteThreadMessageQuotes({ itemId, clientKey }),
          deletingAttachments(
            deletingCommentThreads(
              threadsOnInboxMessage({ itemId, clientKey }),
              deletingInboxItems(
                eq(inboxItem.id, itemId),
                deleteStartedItem({ itemId, clientKey }),
              ),
            ),
          ),
        ),
  );
}

const findAgentItem = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...AgentKeySchema.fields, key: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, title: Schema.String, asking: Schema.Boolean }),
  execute: ({ userId, agentId, key }) =>
    Database.use((db) =>
      db
        .select({ id: inboxItem.id, title: inboxItem.title, asking: ASKING })
        .from(inboxItem)
        .where(
          and(
            eq(inboxItem.userId, userId),
            eq(inboxItem.agentId, agentId),
            eq(inboxItem.key, key),
            itemReachableBy(userId),
          ),
        ),
    ),
});

export function replyInboxItem(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  key: string,
  text: string,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return Effect.gen(function* () {
    const found = yield* findAgentItem({ ...agent, key });

    if (Option.isNone(found)) return Option.none();

    const written = yield* writeInboxMessage(
      agent.userId,
      found.value.id,
      { author: INBOX_MESSAGE_AUTHOR.AGENT, addresseeId: null, clientKey: null },
      text,
      [],
    );

    return Option.map(written, (each) => each.item);
  });
}

export function withdrawInboxMessage(
  db: MemberDatabase,
  itemId: string,
  clientKey: string,
): InboxStoreEffect<void> {
  const withdrawn = Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    yield* withdrawAnswer({ db, itemId, answerKey: clientKey, openAsk: null, now });
    yield* deleteMessage({ itemId, clientKey });
  });

  return Effect.flatMap(findItem({ db, itemId }), (found) =>
    Option.isNone(found) ? Effect.void : transactionArmingDueChecks(withdrawn),
  );
}

type AccountWaitingRow = AccountInboxEntry & Pick<InboxStamp, "status">;

export function accountWaitingItems(
  db: MemberDatabase,
): InboxStoreEffect<readonly AccountWaitingRow[]> {
  return Effect.map(findWaitingItems({ db }), (rows) =>
    rows.map(({ taskId, ...row }) => ({
      ...row,
      snoozedUntil: row.remindAt,
      taskId: taskId,
      postedAt: row.postedAt.getTime(),
      updatedAt: row.updatedAt.getTime(),
    })),
  );
}

export function accountWaitingStamps(db: MemberDatabase): InboxStoreEffect<readonly InboxStamp[]> {
  return Effect.map(findWaitingStamps({ db }), (rows) =>
    rows.map((row) => ({ ...row, updatedAt: row.updatedAt.getTime() })),
  );
}

const countWaitingDue = SqlSchema.findOne({
  Request: Schema.Struct({ db: MemberDatabaseSchema, now: Schema.Number }),
  Result: Schema.Struct({ waiting: Schema.Number }),
  execute: ({ db, now }) =>
    db.selectInboxItems(
      { waiting: sql<number>`count(*)::int` },
      and(
        waitingOnReader(db.userId),
        sql`coalesce(${remindAtMillisFor(db.userId)} <= ${now}, true)`,
        not(setAsideFor(db.userId)),
      ),
    ),
});

export function inboxWaitingCount(db: MemberDatabase, now: number): InboxStoreEffect<number> {
  return countWaitingDue({ db, now }).pipe(
    Effect.catchTag("NoSuchElementError", Effect.die),
    Effect.map((row) => row.waiting),
  );
}

const findItemWaitsOn = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ waitsOn: Schema.String }),
  execute: (itemId) =>
    Database.use((db) =>
      db.select({ waitsOn: WAITS_ON }).from(inboxItem).where(eq(inboxItem.id, itemId)),
    ),
});

const findItemWaitsOnOf = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ waitsOn: Schema.String, owner: Schema.String }),
  execute: (itemId) =>
    Database.use((db) =>
      db
        .select({ waitsOn: WAITS_ON, owner: inboxItem.userId })
        .from(inboxItem)
        .where(eq(inboxItem.id, itemId)),
    ),
});

export function inboxItemWaitsOnOf(
  itemId: string,
): InboxStoreEffect<Option.Option<{ readonly waitsOn: string; readonly owner: string }>> {
  return findItemWaitsOnOf(itemId);
}

const THREADS_OF = { TASK: "task", AGENTS: "agents" } as const;

const findThreadMembers = SqlSchema.findAll({
  Request: Schema.Struct({
    of: Schema.Literals(Object.values(THREADS_OF)),
    ids: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({
    owner: Schema.String,
    addressee: Schema.NullOr(Schema.String),
    assignee: Schema.NullOr(Schema.String),
  }),
  execute: ({ of, ids }) =>
    Database.use((db) =>
      db
        .selectDistinct({
          owner: inboxItem.userId,
          addressee: inboxItem.addresseeId,
          assignee: task.assigneeId,
        })
        .from(inboxItem)
        .leftJoin(task, eq(task.id, inboxItem.taskId))
        .where(
          of === THREADS_OF.TASK
            ? inArray(inboxItem.taskId, [...ids])
            : inArray(inboxItem.agentId, [...ids]),
        ),
    ),
});

function threadMembers(
  of: (typeof THREADS_OF)[keyof typeof THREADS_OF],
  ids: readonly string[],
): InboxStoreEffect<readonly string[]> {
  if (ids.length === 0) return Effect.succeed([]);

  return Effect.map(findThreadMembers({ of, ids }), (rows) => [
    ...new Set(
      rows.flatMap((row) =>
        [row.owner, row.addressee, row.assignee].filter((userId) => userId !== null),
      ),
    ),
  ]);
}

export function taskThreadMembers(taskId: string): InboxStoreEffect<readonly string[]> {
  return threadMembers(THREADS_OF.TASK, [taskId]);
}

export function agentThreadMembers(
  agentIds: readonly string[],
): InboxStoreEffect<readonly string[]> {
  return threadMembers(THREADS_OF.AGENTS, agentIds);
}

export function inboxItemWaitsOn(itemId: string): InboxStoreEffect<Option.Option<string>> {
  return Effect.map(
    findItemWaitsOn(itemId),
    Option.map((row) => row.waitsOn),
  );
}

export function accountInboxTasks(
  db: MemberDatabase,
): InboxStoreEffect<readonly AccountInboxTask[]> {
  return Effect.map(findTasksWithItems({ db }), (rows) =>
    rows.map(({ taskId, ...row }) => ({
      ...row,
      taskId: taskId,
      updatedAt: row.updatedAt.getTime(),
    })),
  );
}
