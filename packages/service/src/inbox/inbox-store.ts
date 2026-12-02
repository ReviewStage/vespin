import { LIVE_COUNT, liveKeysBound, liveKeysIn } from "@repo/database/core/live-statement";
import {
  Database,
  type DatabaseServices,
  queryBuilder,
  type StoreFailure,
} from "@repo/database/core/query";
import { CURRENT_TXID } from "@repo/database/core/txid";
import { AGENT_SHOWN_NAME, containing } from "@repo/database/models/agent-store";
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
  agentReachableBy,
  agentSeenBy,
  agentVisibleTo,
  isWorkspaceMember,
  taskReachableBy,
  workspaceReachableBy,
} from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment, servedColumns } from "@repo/database/schemas/attachment";
import { member, organization, user } from "@repo/database/schemas/auth";
import { automation } from "@repo/database/schemas/automation";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxItemRead } from "@repo/database/schemas/inbox-item-read";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { task } from "@repo/database/schemas/task";
import { INBOX_ATTACHMENT_KIND } from "@repo/database/storage-vocabulary";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  attachmentSync,
  inboxItemReadSync,
  inboxItemSync,
  inboxMessageSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import type { AccountInboxEntry, AccountInboxTask } from "@repo/features/account-inbox-wire";
import type { AgentAttachment } from "@repo/features/agent-wire";
import type { ConversationMediaType } from "@repo/features/conversation-picture-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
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
  fieldValueWords,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_ASK_STATUS_MOVES,
  INBOX_BOUNDS,
  INBOX_FILE_TYPE,
  INBOX_MESSAGE_AUTHOR,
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
  type InboxStatus,
  inboxAnswersRefusal,
  inboxAnswersSchema,
  inboxFileOfRow,
  inboxReadAskSchema,
  knownAsk,
  standingAsk,
  statusesMovingTo,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { insideCode } from "@repo/features/mention-link";
import { searchTokens } from "@repo/features/search-tokens";
import {
  MP4_TYPE,
  PLAYABLE_VIDEO_TYPE,
  type PlayableVideoType,
  playableVideoTypeSchema,
} from "@repo/features/video-signature";
import {
  and,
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
  max,
  ne,
  not,
  notExists,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { type AnyPgColumn, type AnyPgTable, alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Result, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { columnAs, liveRowsStatement, outerJoined } from "../live/live-read-binding.js";
import {
  type AttachmentUploads,
  phoneCopyType,
  putAttachment,
  withAttachmentUploads,
} from "../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../storage/blob-store.js";
import type { SyncMoved } from "../sync/live-query.js";

/**
 * inbox-store.ts -- the developer's inbox: the items a task's coding agents post, close, and read as threads of messages with asks, and the developer's answers to them.
 *
 * Every statement names the account beside the task, the agent, or the
 * item. An item is its agent's, written under the member who started the
 * agent, and the task's inbox is the workspace's: every member of the
 * task's workspace reads and answers it, gated on that membership
 * (`workspace-store.ts`), so an item of a workspace the account is not in
 * reads and writes exactly as one that names nothing. An agent posts an item under a key of its own, which is
 * one row per agent and key: posting under a key it used before writes
 * that row again, moves its revision on, and opens it again whether it was
 * answered or closed, so the agent keeps an item current rather than
 * posting it twice. From version 5 an item is a thread of messages, and
 * a post is the agent's message on it: its words, and the ask they end
 * with, held open by the item (`open_ask_message_id`), any ask held open
 * before replaced, only the standing keys of an ask's JSON ever rewritten.
 * A Manager's ask on a message of its chat is an item keyed by that
 * message, and a thread of the chat holds one open ask as an item does: an
 * ask posted on one of its messages replaces the ask an item keyed by
 * another of them holds open, that item closed as its agent closes one.
 * The row keeps the title, blocks, and response beside the thread as the
 * view of that ask a desktop before version 5 reads, as the wire's own JSON
 * under the version of the vocabulary that wrote them, decoded on every
 * read against the wire's closed shapes; a post that asks nothing waits on
 * nobody, and its item stands to such a desktop as a note already settled,
 * its words its message. An image block is posted by a path and kept by an
 * attachment: the caller reads the file's bytes from the agent's sandbox
 * and hands them in beside the post, and the post writes each as a file of
 * its message (`@repo/database/schemas/attachment`) under an id minted
 * here, which the block kept on the item names in the path's place; the
 * item's own files from before version 5 go with the same write. A post
 * counts the agent's open items against the bound
 * under a lock on the agent's own row, so two posts of one step cannot both
 * slip under it. Only what the agent asks moves the revision: a post, or a
 * close, which withdraws the ask held open with its reason. An answer by
 * revision, as a desktop before version 5 sends one, is taken only by the
 * revision it names and only while the item is open, so an answer to an
 * item the agent has since changed is refused rather than taken for what
 * it now asks; an answer by the ask's message, from version 5, only while
 * the item holds that ask open, checked against it. Either is written as
 * the member's message that answers the ask, under the answer's key, with
 * its words and its files, the ask stood answered and the item answered
 * with the answer's view; an item from before version 5, which holds no
 * ask, keeps the answer and its files as its own, deleted when the agent
 * posts the item again. An answer sent again under the key it was taken by
 * finds it taken, and one taken back takes its message with it and opens
 * the ask again. A member may instead close the item without an answer,
 * at the revision they were shown, which withdraws the ask it holds open
 * with no reason, an agent's close always giving one, and moves no
 * revision; a close taken back opens the ask again. A member of the item's
 * workspace, or the item's agent, writes a message on its thread at any
 * point, open or settled: the message and its files are written in one
 * write that moves the item's last change and nothing else of it, so every
 * read that compares where items stand sees the thread move, and a member's
 * message sent again under its key finds the one it wrote. A post under the
 * item's key leaves the thread and its files standing. A read carries the
 * thread twice: as a desktop before version 5 draws it, without the
 * messages that ask or answer, which the item's own fields stand for; and
 * whole, its first message and the ask it holds open however long it runs,
 * each ask as it stands on the item, so one a deployment from before
 * version 5 left open while it closed the item reads withdrawn. What waits across
 * the account, every open item on its tasks, is read on
 * its own index, so a desktop can hold that read whichever task is open.
 * Every read of an item says whether it is unread for the member reading
 * it, by that member's own marker (`@repo/database/schemas/inbox-item-read`):
 * an item is unread while it changed after the last change they read
 * through, or while they marked it unread and have not read it since. A
 * member's own answer or message marks it read for them in the same write,
 * and marking an item read, or every item their Inbox lists, writes only
 * their own marker and only where it moves, so opening an item already
 * read writes nothing. The stamps a held read compares carry the reader's
 * unread state too, so a marker moved wakes that member's held reads.
 * Every function is an effect over the ambient `SqlClient` and names no
 * database of its own.
 */

/** What an inbox store operation answers: an effect over the ambient client, composed into whatever called it. */
export type InboxStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

/** A write of the store that keeps files: its bytes are put in the Blob store first, which may fail too. */
export type InboxFileWriteEffect<A> = Effect.Effect<
  A,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
>;

/** The agent an item belongs to, as every write of the agent's names it: the task it works on, none for an agent on no task. */
export interface InboxAgent {
  readonly userId: string;
  readonly taskId: string | null;
  readonly agentId: string;
}

/** Why a post was not written. */
export const INBOX_POST_REFUSAL = {
  /** The agent is no longer the account's. */
  NO_AGENT: "no-agent",
  /** The post names no title and opens a thread under a key with no item, which needs one. */
  NO_TITLE: "no-title",
  /** The post addresses its ask to an account that is no member of the agent's workspace. */
  NO_ADDRESSEE: "no-addressee",
  /** The post addresses its ask to a member of the workspace who may not read its thread (`itemVisibleTo`): one who sees not the agent, or not its task, as their GitHub access stands. */
  ADDRESSEE_CANNOT_SEE: "addressee-cannot-see",
} as const;

export type InboxPostRefusal = (typeof INBOX_POST_REFUSAL)[keyof typeof INBOX_POST_REFUSAL];

/** Where one item stands, without what it says. */
export interface InboxStamp {
  readonly id: string;
  readonly revision: number;
  readonly status: InboxItem["status"];
  readonly updatedAt: number;
  /** Whether the item is unread for the member the stamps were read for. */
  readonly unread: boolean;
  /** The member the item waits on: its task's assignee, else its agent's starter, as on an item on no task. */
  readonly waitsOn: string;
}

/** An item as the service holds it, beyond what the wire carries: the key its answer was taken under. */
export interface StoredInboxItem {
  readonly item: InboxItem;
  readonly answerKey: string | null;
}

/** One picture as a post hands it in and a read answers it: the type its bytes were sniffed to be, a still's or a video's, and the bytes. */
export interface InboxImage {
  readonly contentType: ConversationMediaType;
  readonly bytes: Uint8Array;
  /** A recording's MP4 copy, made in the agent's sandbox beside it for a phone; none for a still, or where the sandbox made none. */
  readonly mp4Bytes?: Uint8Array | undefined;
  /** Where its bytes already stand in the Blob store, its copy for a phone with them, where its sandbox uploaded them; none where the store is to put them. */
  readonly stored?: StoredAttachment | undefined;
}

/** A picture its sandbox already uploaded to the Blob store. */
export interface StoredInboxImage extends InboxImage {
  readonly stored: StoredAttachment;
}

/** A picture as the agent's message on a thread carries it: its file's own name, the type its bytes were sniffed to be, and the bytes. */
export interface InboxNamedImage extends InboxImage {
  readonly name: string;
}

/** One file of a message's as the store writes it: its own name, its type, where its bytes stand in the Blob store, whose id it is kept under, and a picture's size as its header states it. */
interface MessageFile {
  readonly name: string;
  readonly contentType: InboxFileType;
  readonly stored: StoredAttachment;
  readonly width: number | null;
  readonly height: number | null;
}

/** A file a message carries as a writer hands it in: its own name, its type, its bytes, and where they stand where they are in the store already. */
interface MessageFileToKeep {
  readonly name: string;
  readonly contentType: InboxFileType;
  readonly bytes: Uint8Array;
  readonly mp4Bytes?: Uint8Array | undefined;
  readonly stored?: StoredAttachment | undefined;
}

/** A file an item's answer carried as a read answers it: the type it traveled as, and the bytes; a picture of a block's reads the same way. */
export interface InboxFile {
  readonly contentType: InboxFileType;
  readonly bytes: Uint8Array;
}

/**
 * An item as a member's write on it answers it: the item as it then stands,
 * and the transaction that wrote it, which a follower of the inbox waits
 * for on its live view; none where this write changed nothing.
 */
export type InboxItemWritten = InboxItem & { readonly txid?: string };

/** A member's read state moved: the transaction that moved it, none where it stood as asked already. */
export interface InboxMarked {
  readonly txid?: string;
}

/** The types a file of an item's may be served under: a picture's, a video's, or any a message's file travels as. */
const inboxFileTypeSchema = Schema.Literals(Object.values(INBOX_FILE_TYPE));

/** The item's own id, named by its table, since a statement over the item alone spells its columns bare and a bare id inside the files' subquery would be the file's. */
const ITEM_ID = sql`${sql.identifier(getTableName(inboxItem))}.${sql.identifier(inboxItem.id.name)}`;

/** A column named by its table, for a subquery nested inside another whose own columns would otherwise take the bare name. */
function qualified(table: AnyPgTable, column: AnyPgColumn): SQL {
  return sql`${sql.identifier(getTableName(table))}.${sql.identifier(column.name)}`;
}

/** The message whose ask the item holds open, named by the item's table, for the subqueries nested in a read of the item. */
const ITEM_OPEN_ASK = qualified(inboxItem, inboxItem.openAskMessageId);

const MESSAGE = {
  id: qualified(inboxMessage, inboxMessage.id),
  author: qualified(inboxMessage, inboxMessage.author),
  userId: qualified(inboxMessage, inboxMessage.userId),
  text: qualified(inboxMessage, inboxMessage.text),
  ask: qualified(inboxMessage, inboxMessage.ask),
  answers: qualified(inboxMessage, inboxMessage.answers),
  addresseeId: qualified(inboxMessage, inboxMessage.addresseeId),
  clientKey: qualified(inboxMessage, inboxMessage.clientKey),
  createdAt: qualified(inboxMessage, inboxMessage.createdAt),
};

/** The files one message of the thread carried, in the order they were attached, each named as an answer's file is, with a picture's size where it was kept. */
const MESSAGE_FILES = sql`(select coalesce(jsonb_agg(jsonb_build_object('attachmentId', ${attachment.id}, 'name', ${attachment.name}, 'mediaType', ${attachment.contentType}, 'width', ${attachment.width}, 'height', ${attachment.height}) order by ${attachment.position}), '[]'::jsonb) from ${attachment} where ${attachment.inboxMessageId} = ${MESSAGE.id})`;

/** As many messages as a read carries. */
const MESSAGES_READ = sql.raw(String(INBOX_BOUNDS.MAX_MESSAGES_READ));

/** A set of the item's messages under the table's own name, so the columns above name them. */
function messagesAs(select: SQL): SQL {
  return sql`(${select}) as ${sql.identifier(getTableName(inboxMessage))}`;
}

/**
 * The item's whole thread as a read carries it: its latest messages, as
 * many as a read carries, and its first message and the one whose ask it
 * holds open, however many were written since, so a long thread never
 * loses what opened it or what waits on an answer.
 */
const THREAD_MESSAGES = messagesAs(
  sql`select * from ${inboxMessage} where ${inboxMessage.itemId} = ${ITEM_ID} and (${inboxMessage.id} in (select ${inboxMessage.id} from ${inboxMessage} where ${inboxMessage.itemId} = ${ITEM_ID} order by ${inboxMessage.createdAt} desc, ${inboxMessage.id} desc limit ${MESSAGES_READ}) or ${inboxMessage.id} = (select ${inboxMessage.id} from ${inboxMessage} where ${inboxMessage.itemId} = ${ITEM_ID} order by ${inboxMessage.createdAt}, ${inboxMessage.id} limit 1) or ${inboxMessage.id} = ${ITEM_OPEN_ASK})`,
);

/**
 * Messages oldest first, each with its author, the member's name as their
 * account holds it now, its words, its files, the ask it ends with and the
 * answer it carries as they were kept, the member an agent's message was
 * addressed to and their name, the key a member's was sent under, and
 * when it was written in epoch milliseconds.
 */
function messagesOf(source: SQL): SQL<unknown> {
  return sql<unknown>`(select coalesce(jsonb_agg(jsonb_build_object('id', ${MESSAGE.id}, 'author', ${MESSAGE.author}, 'userId', ${MESSAGE.userId}, 'name', (select "name" from ${user} where ${user.id} = ${MESSAGE.userId}), 'text', ${MESSAGE.text}, 'files', ${MESSAGE_FILES}, 'ask', ${MESSAGE.ask}, 'answers', ${MESSAGE.answers}, 'addresseeId', ${MESSAGE.addresseeId}, 'addresseeName', (select "name" from ${user} where ${user.id} = ${MESSAGE.addresseeId}), 'clientKey', ${MESSAGE.clientKey}, 'createdAt', floor(extract(epoch from ${MESSAGE.createdAt}) * 1000)::bigint) order by ${MESSAGE.createdAt}, ${MESSAGE.id}), '[]'::jsonb) from ${source})`;
}

/** Whether the item is settled: answered, or closed by its agent. */
const SETTLED = sql`${inboxItem.status} <> ${INBOX_STATUS.OPEN}`;

/**
 * Whether an open item is a notice: its agent's post asked nothing, so it
 * holds no ask open and waits on the developer's nod alone, takes no place
 * among the agent's open asks, and no withdrawal finds it.
 */
const NOTICE = sql`${inboxItem.openAskMessageId} is null`;

/** Whether the item holds an ask open: open, and no notice. */
const ASKING = sql<boolean>`(${inboxItem.status} = ${INBOX_STATUS.OPEN} and not (${NOTICE}))`;

/**
 * Whether the item is its agent's turn: it holds an ask open and a member
 * wrote its thread's latest message, a follow-up the agent owes an answer
 * to, as the panel reads it (`inboxAgentsTurn`). It waits on no reader
 * until the agent posts again, though its ask stands and takes an answer.
 */
const AGENTS_TURN = sql<boolean>`(${ASKING} and ${inboxItem.memberWroteLast})`;

const ITEM_TABLE = sql.identifier(getTableName(inboxItem));
const ITEM_UPDATED_AT = sql`${ITEM_TABLE}.${sql.identifier(inboxItem.updatedAt.name)}`;
const ITEM_READ_THROUGH = sql`${ITEM_TABLE}.${sql.identifier(inboxItem.readThrough.name)}`;

const READ = {
  itemId: qualified(inboxItemRead, inboxItemRead.itemId),
  userId: qualified(inboxItemRead, inboxItemRead.userId),
  readThrough: qualified(inboxItemRead, inboxItemRead.readThrough),
  markedUnread: qualified(inboxItemRead, inboxItemRead.markedUnread),
  remindAt: qualified(inboxItemRead, inboxItemRead.remindAt),
  remindThrough: qualified(inboxItemRead, inboxItemRead.remindThrough),
  remindMessageId: qualified(inboxItemRead, inboxItemRead.remindMessageId),
};

/**
 * Whether the item is unread for the reader: marked unread by them, or
 * changed after the later of the change they read through and the instant
 * the item itself is read through by everyone, which stands only on an item
 * from before unread was kept. A reader with no marker reads it by the
 * item's instant alone, so an item posted since is unread until they read
 * it and one that stood before is read until it changes.
 */
function unreadFor(readerId: string): SQL<boolean> {
  const noMarker = sql`${ITEM_UPDATED_AT} > coalesce(${ITEM_READ_THROUGH}, '-infinity'::timestamptz)`;

  return sql<boolean>`coalesce((select ${READ.markedUnread} or ${ITEM_UPDATED_AT} > coalesce(greatest(${READ.readThrough}, ${ITEM_READ_THROUGH}), '-infinity'::timestamptz) from ${inboxItemRead} where ${READ.itemId} = ${ITEM_ID} and ${READ.userId} = ${readerId}), ${noMarker})`;
}

/** Whether the reader marked the item unread and has not read it since, as their marker holds it; false where they keep no marker. */
function markedUnreadFor(readerId: string): SQL<boolean> {
  return sql<boolean>`coalesce((select ${READ.markedUnread} from ${inboxItemRead} where ${READ.itemId} = ${ITEM_ID} and ${READ.userId} = ${readerId}), false)`;
}

/** Whether the reader's marker holds a reminder no change of the item ended (`remindAtFor`), inside a read of their marker. */
const REMINDER_STANDS = sql`coalesce(${READ.remindThrough} >= ${ITEM_UPDATED_AT}, not ${READ.markedUnread} and ${READ.readThrough} >= ${ITEM_UPDATED_AT})`;

/**
 * When the reader's reminder on the item comes due, as their marker holds
 * it, while the item has not changed since they set it; null where they
 * set none, canceled it, keep no marker, or a change ended it. Note that a
 * reminder whose time has passed still answers its time, which the reader
 * lists the item by, since it came back then, and that a reminder with no
 * change of its own stands as the release before it weighed one, while the
 * item is read, because that release set one by marking the item read,
 * canceled one by marking it unread, and goes on serving the migrated
 * database for a while.
 */
function remindAtFor(readerId: string): SQL<Date | null> {
  return sql<Date | null>`(select ${READ.remindAt} from ${inboxItemRead} where ${READ.itemId} = ${ITEM_ID} and ${READ.userId} = ${readerId} and ${REMINDER_STANDS})`;
}

/** The message of the item's thread the reader's reminder stands on, while it stands as `remindAtFor` reads it; null where it stands on the item as a whole or none stands. */
function remindMessageIdFor(readerId: string): SQL<string | null> {
  return sql<
    string | null
  >`(select ${READ.remindMessageId} from ${inboxItemRead} where ${READ.itemId} = ${ITEM_ID} and ${READ.userId} = ${readerId} and ${REMINDER_STANDS})`;
}

/** `remindAtFor` in epoch milliseconds, as the wire carries an instant; null where the reader set no reminder on the item. */
function remindAtMillisFor(readerId: string): SQL<number | null> {
  return sql<number | null>`floor(extract(epoch from ${remindAtFor(readerId)}) * 1000)::float8`;
}

type LiveReminderForResult = { remindAt: SQL; snoozedUntil: SQL };

/**
 * The reader's reminder as a live read carries it: under `remindAt`, and
 * under `snoozedUntil`, the key a desktop from before the rename reads,
 * which goes with the minimum supported desktop version.
 */
function liveReminderFor(readerId: string): LiveReminderForResult {
  return { remindAt: remindAtFor(readerId), snoozedUntil: remindAtFor(readerId) };
}

/** The member the item's agent addressed it to, while a member of its workspace; qualified as `WAITS_ON` is. */
const ADDRESSEE = sql<
  string | null
>`(select ${qualified(member, member.userId)} from ${member} where ${qualified(member, member.organizationId)} = ${qualified(inboxItem, inboxItem.organizationId)} and ${qualified(member, member.userId)} = ${qualified(inboxItem, inboxItem.addresseeId)})`;

/**
 * The member an item waits on: the member its agent addressed it to while
 * a member of its workspace, or, where it names none or they left, its
 * task's assignee while a member of its workspace,
 * or the member who started its agent where the task has nobody assigned
 * or is assigned to a member who left, or the item stands on no task. A
 * scalar read rather than a join, because `returning` projects it too and
 * joins nothing, and every name is qualified, because it is nested in reads
 * that join the task themselves.
 */
const WAITS_ON = sql<string>`coalesce(${ADDRESSEE}, (select ${qualified(task, task.assigneeId)} from ${task} inner join ${member} on ${qualified(member, member.organizationId)} = ${qualified(task, task.organizationId)} and ${qualified(member, member.userId)} = ${qualified(task, task.assigneeId)} where ${qualified(task, task.id)} = ${qualified(inboxItem, inboxItem.taskId)}), ${qualified(inboxItem, inboxItem.userId)})`;

/** Whether the item's agent addressed it to a member still in its workspace, who `WAITS_ON` then names; qualified as `WAITS_ON` is. */
const ADDRESSED = sql<boolean>`(${ADDRESSEE} is not null)`;

/** The name of the member an item waits on (`WAITS_ON`), as their account holds it; none once the account is gone. */
const WAITS_ON_NAME = sql<
  string | null
>`(select "name" from ${user} where ${user.id} = ${WAITS_ON})`;

/**
 * When a settled item was settled, in epoch milliseconds: the instant kept,
 * or, on an item settled before it was kept, its last change, which no
 * message has moved yet, since the first one keeps that instant first.
 */
const SETTLED_AT = sql<
  number | null
>`floor(extract(epoch from coalesce(${inboxItem.settledAt}, case when ${SETTLED} then ${inboxItem.updatedAt} end)) * 1000)::float8`;

/** The columns every read and every `returning` projects for the reader, so a row decodes one way whatever wrote it. */
function inboxColumns(readerId: string) {
  return {
    ...INBOX_ITEM_COLUMNS,
    unread: unreadFor(readerId),
    markedUnread: markedUnreadFor(readerId),
    remindAt: remindAtMillisFor(readerId),
    remindMessageId: remindMessageIdFor(readerId),
  };
}

/** What an item says whoever reads it. */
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
  // A scalar read rather than a join, because `returning` projects these too and joins nothing.
  answeredByName: sql<
    string | null
  >`(select "name" from ${user} where ${user.id} = ${inboxItem.answeredBy})`,
  closedReason: inboxItem.closedReason,
  closedBy: inboxItem.closedBy,
  closedByName: sql<
    string | null
  >`(select "name" from ${user} where ${user.id} = ${inboxItem.closedBy})`,
  thread: messagesOf(THREAD_MESSAGES),
  openAskMessageId: inboxItem.openAskMessageId,
  postedAt: inboxItem.postedAt,
  settledAt: SETTLED_AT,
  updatedAt: inboxItem.updatedAt,
};

const FileRowSchema = Schema.Struct({
  attachmentId: Schema.String,
  name: Schema.String,
  mediaType: Schema.String,
  width: Schema.NullOr(Schema.Number),
  height: Schema.NullOr(Schema.Number),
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
  createdAt: Schema.Number,
});

type MessageRow = typeof MessageRowSchema.Type;

/** A message as the wire carries it: the member named where their account stands, no files where it carried none, its ask as it stands on the item, whom it was addressed to where their account stands, and the key it was sent under where `keysFor` names the member who sent it. */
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
      : { member: { userId: row.userId, name: row.name } }),
    text: row.text,
    ...(row.files.length === 0
      ? undefined
      : { files: row.files.map((file) => inboxFileOfRow(file)) }),
    ...(row.ask === null ? undefined : { ask: standingAsk(row.ask, row.id, item) }),
    ...(row.answers === null ? undefined : { answers: row.answers }),
    ...(row.addresseeId === null || row.addresseeName === null
      ? undefined
      : { addressedTo: { userId: row.addresseeId, name: row.addresseeName } }),
    ...(keysFor === undefined || row.userId !== keysFor || row.clientKey === null
      ? undefined
      : { clientKey: row.clientKey }),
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
  closedBy: Schema.NullOr(Schema.String),
  closedByName: Schema.NullOr(Schema.String),
  thread: Schema.Array(MessageRowSchema),
  openAskMessageId: Schema.NullOr(Schema.String),
  postedAt: InstantColumnSchema,
  settledAt: Schema.NullOr(Schema.Number),
  updatedAt: InstantColumnSchema,
  unread: Schema.Boolean,
  markedUnread: Schema.Boolean,
  remindAt: Schema.NullOr(Schema.Number),
  remindMessageId: Schema.NullOr(Schema.String),
});

type InboxRow = typeof InboxRowSchema.Type;

/**
 * A row as the wire carries it, each absent field left out rather than
 * null. Note that a member's message carries the key it was sent under to
 * that member alone, named by `keysFor` on a read answering their own
 * write, so no other member, and no agent, is ever handed one.
 */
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
      ...(row.thread.length === 0 ? undefined : { thread: row.thread.map(message) }),
      postedAt: row.postedAt.getTime(),
      ...(row.settledAt === null ? undefined : { settledAt: row.settledAt }),
      updatedAt: row.updatedAt.getTime(),
      unread: row.unread,
      ...(row.markedUnread ? { markedUnread: true } : undefined),
      // Note that the reminder is carried under `snoozedUntil` too, as `liveReminderFor` carries it.
      ...(row.remindAt === null
        ? undefined
        : { remindAt: row.remindAt, snoozedUntil: row.remindAt }),
      ...(row.remindMessageId === null ? undefined : { remindMessageId: row.remindMessageId }),
    },
    answerKey: row.answerKey,
  };
}

const AgentKeySchema = Schema.Struct({ userId: Schema.String, agentId: Schema.String });

/** An item row's workspace: the column itself, never null since `20261015062923_organization_not_null`, so a membership check reaches its indexes. */
const ITEM_WORKSPACE = sql<string>`${inboxItem.organizationId}`;

/** The condition that the item a statement reads names no agent, or one the account sees as its GitHub access allows (`agentSeenBy`). */
function itemAgentSeenBy(userId: string): SQL {
  const seen = exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(and(eq(agentTable.id, inboxItem.agentId), agentSeenBy(userId))),
  );

  return sql`(${isNull(inboxItem.agentId)} or ${seen})`;
}

/** The condition that the account is a member of the workspace of the item a statement reads, and sees the agent that posted it: what an agent's own reads of its items keep, under the member who started it, as it acts as itself (`agentReachableBy`). What a member reads keeps `itemVisibleTo`. */
function itemReachableBy(userId: string): SQL {
  return sql`(${workspaceReachableBy(userId, ITEM_WORKSPACE)} and ${itemAgentSeenBy(userId)})`;
}

/**
 * The condition that the account may read the item a statement reads, the
 * one rule every Inbox read keeps, a count as much as a list or
 * a read by id: it reaches the item (`itemReachableBy`), and for an item on a
 * task that task too (`taskReachableBy`); an item on no task, its agent's
 * on no task, follows that agent alone. Note that the task is asked as
 * well, because a teammate's agent may reach the reader while its task, on
 * a token the reader's reads no repository of, does not, and then its items
 * stand nowhere the reader looks, as the agent does (`agentVisibleTo`).
 */
function itemVisibleTo(userId: string): SQL {
  const taskReached = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, inboxItem.taskId), taskReachableBy(userId))),
  );

  return sql`(${itemReachableBy(userId)} and (${isNull(inboxItem.taskId)} or ${taskReached}))`;
}

/** The step a link names the agent's workspace by: its slug, or its id where it has none, as a description's picture names it. */
const AGENT_WORKSPACE_STEP = sql<string>`coalesce((select ${organization.slug} from ${organization} where ${organization.id} = ${agentTable.organizationId}), ${agentTable.organizationId})`;

/** The agent's row under its own lock, where the account started it and is still a member of its workspace, which serializes one agent's posts. */
const lockAgent = SqlSchema.findOneOption({
  Request: AgentKeySchema,
  Result: Schema.Struct({
    id: Schema.String,
    organizationId: Schema.String,
    workspaceStep: Schema.String,
  }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          organizationId: agentTable.organizationId,
          workspaceStep: AGENT_WORKSPACE_STEP,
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
  itemId: Schema.String,
  author: Schema.Literals(Object.values(INBOX_MESSAGE_AUTHOR)),
  userId: Schema.NullOr(Schema.String),
  text: Schema.String,
  // Note that the ask is taken as it is typed, because it is written as the read shape whole and a type a newer deployment named encodes to no other shape.
  ask: Schema.NullOr(Schema.toType(inboxReadAskSchema)),
  answers: Schema.NullOr(inboxAnswersSchema),
  /** The member an agent's post was addressed to; null where it named none, and on a member's message. */
  addresseeId: Schema.NullOr(Schema.String),
  clientKey: Schema.NullOr(Schema.String),
  now: Schema.Date,
});

/** The message written on the item's thread; nothing where a message of the item's stands under its key already. */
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

/** Whether a member wrote the item's latest message, kept on the item as written. */
const keepLastWriter = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, memberWroteLast: Schema.Boolean }),
  execute: ({ itemId, memberWroteLast }) =>
    Database.use((db) =>
      db.update(inboxItem).set({ memberWroteLast }).where(eq(inboxItem.id, itemId)),
    ),
});

/** Whether a member wrote the item's latest message, read again from its thread as it now stands, after a message is taken off it. */
const rereadLastWriter = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String }),
  execute: ({ itemId }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({
          memberWroteLast: sql`coalesce((select ${inboxMessage.author} = ${INBOX_MESSAGE_AUTHOR.MEMBER} from ${inboxMessage} where ${inboxMessage.itemId} = ${itemId} order by ${inboxMessage.createdAt} desc, ${inboxMessage.id} desc limit 1), false)`,
        })
        .where(eq(inboxItem.id, itemId)),
    ),
});

/**
 * The message written on the item's thread, which is its latest, and the
 * item marked by who wrote it (`memberWroteLast`); nothing where a message
 * of the item's stands under its key already, which marks nothing.
 */
function insertMessage(
  message: typeof MessageWriteSchema.Type,
): InboxStoreEffect<Option.Option<{ readonly id: string }>> {
  return Effect.tap(insertMessageRow(message), (written) =>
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
  /** The task its item stands on, which moves the file with it; null for an item on no task, whose file goes with the item alone. */
  taskId: Schema.NullOr(Schema.String),
  organizationId: Schema.String,
  itemId: Schema.String,
  name: Schema.String,
  position: Schema.Number,
  contentType: inboxFileTypeSchema,
  /** Where its bytes stand in the Blob store, under the id the file is kept under, which the message's words may name it by. */
  stored: StoredAttachmentSchema,
  width: Schema.NullOr(Schema.Int),
  height: Schema.NullOr(Schema.Int),
  now: Schema.Date,
  messageId: Schema.String,
});

/**
 * The size a picture states in its header, kept beside it so a reader can
 * stand it at its shape before its bytes arrive; none for any other file, or
 * a picture whose header states none. Note that only a write fills it, so a
 * file written before stands with none.
 */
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
        files.map(({ now, itemId, messageId, stored, ...file }) => ({
          ...file,
          ...storedAttachmentColumns(stored),
          inboxItemId: itemId,
          inboxMessageId: messageId,
          kind: INBOX_ATTACHMENT_KIND.MESSAGE,
          createdAt: now,
        })),
      ),
    ),
});

/**
 * Where a file's bytes are to stand: in the Blob store already, where its
 * sandbox uploaded them, or put there now, a recording's or a clip's copy
 * for a phone beside them, under a fresh id.
 */
function storedOf(file: {
  readonly contentType: string;
  readonly bytes: Uint8Array;
  readonly mp4Bytes?: Uint8Array | undefined;
  readonly stored?: StoredAttachment | undefined;
}): Effect.Effect<StoredAttachment, BlobStoreFailure, AttachmentUploads> {
  if (file.stored !== undefined) return Effect.succeed(file.stored);
  const copyType = phoneCopyType(file.contentType);

  const phone =
    file.mp4Bytes === undefined || copyType === undefined
      ? undefined
      : { bytes: file.mp4Bytes, contentType: copyType };

  return putAttachment(file.bytes, file.contentType, phone);
}

/** A message's file as the store writes it, its bytes put in the Blob store where they are not there already. */
function messageFileOf(
  file: MessageFileToKeep,
): Effect.Effect<MessageFile, BlobStoreFailure, AttachmentUploads> {
  return Effect.map(storedOf(file), (stored) => ({
    name: file.name,
    contentType: file.contentType,
    stored,
    ...pictureSizeOf(file.bytes),
  }));
}

/** A member's files, as they traveled, as the store writes them, each put in the Blob store. */
function memberFilesOf(
  files: readonly AgentAttachment[],
): Effect.Effect<readonly MessageFile[], BlobStoreFailure, AttachmentUploads> {
  return Effect.forEach(files, (file) =>
    messageFileOf({ name: file.name, contentType: file.mediaType, bytes: bytesOf(file) }),
  );
}

/** A message's files written as rows of the item's in one statement, each naming the message, at its place among the message's files. */
function writeMessageFiles(
  files: readonly (typeof MessageFileWriteSchema.Type)[],
): InboxStoreEffect<void> {
  return files.length === 0 ? Effect.void : insertMessageFiles(files);
}

/** Where an ask is to stand: open again, answered, replaced, or withdrawn with why. */
const AskStandingSchema = Schema.Struct({
  status: Schema.Literals(Object.values(INBOX_ASK_STATUS)),
  withdrawnReason: Schema.NullOr(Schema.String),
  /** When a withdrawn ask was withdrawn, in epoch milliseconds; null on any other standing. */
  withdrawnAt: Schema.NullOr(Schema.Number),
  /** The member whose close withdrew the ask, by their id; null on any other standing. */
  withdrawnBy: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

/**
 * The keys of an ask's standing merged over the ask as it was kept, a null
 * one left out. Note that nothing else of the ask is written, because a
 * deployment that does not know the ask's type must never strip the keys it
 * does not read, and that a withdrawal's time and closer are taken off
 * first, so an ask opened again never keeps those of a withdrawal that no
 * longer stands.
 */
function askStanding({
  status,
  withdrawnReason,
  withdrawnAt,
  withdrawnBy = null,
}: typeof AskStandingSchema.Type): SQL {
  const standing = sql`jsonb_strip_nulls(jsonb_build_object('status', ${status}::text, 'withdrawnReason', ${withdrawnReason}::text, 'withdrawnAt', ${withdrawnAt}::bigint, 'withdrawnBy', ${withdrawnBy}::text))`;

  return sql`(${inboxMessage.ask} - 'withdrawnAt' - 'withdrawnBy') || ${standing}`;
}

/** A message's ask's status, as it was kept. */
const ASK_STATUS = sql<string>`${inboxMessage.ask} ->> 'status'`;

/** Whether a message's ask stands open, as it was kept. */
const ASK_KEPT_OPEN = sql`${ASK_STATUS} = ${INBOX_ASK_STATUS.OPEN}`;

/** Whether a message's ask stands in a status among `from`, every one by default, that may move to `to`. */
function askMovesTo(to: InboxAskStatus, from?: readonly InboxAskStatus[]): SQL {
  return inArray(ASK_STATUS, statusesMovingTo(INBOX_ASK_STATUS_MOVES, to, from));
}

/** Whether the item stands in a status among `from`, every one by default, that may move to `to`. */
function itemMovesTo(to: InboxStatus, from?: readonly InboxStatus[]): SQL {
  return inArray(inboxItem.status, statusesMovingTo(INBOX_STATUS_MOVES, to, from));
}

/** Every ask of the item kept open, but the one message's named, set to stand as given: what a post replaces and a close withdraws. */
const settleOpenAsks = SqlSchema.void({
  Request: Schema.Struct({
    ...AskStandingSchema.fields,
    itemId: Schema.String,
    except: Schema.NullOr(Schema.String),
  }),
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
        ),
    ),
});

/** The ask of the one message named set to stand as given, where its moves allow it: what an answer settles and an answer taken back opens again; the message's id where it moved. */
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

/** The item pointed at the message whose ask it now holds open, or at none. */
const holdAsk = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, messageId: Schema.NullOr(Schema.String) }),
  execute: ({ itemId, messageId }) =>
    Database.use((db) =>
      db.update(inboxItem).set({ openAskMessageId: messageId }).where(eq(inboxItem.id, itemId)),
    ),
});

/** The ask the item holds open, by its message, where the account reaches the item and it stands open: the ask an answer settles. */
const findOpenAsk = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, itemId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, ask: inboxReadAskSchema }),
  execute: ({ userId, itemId }) =>
    Database.use((db) =>
      db
        .select({ id: inboxMessage.id, ask: inboxMessage.ask })
        .from(inboxMessage)
        .innerJoin(inboxItem, eq(inboxItem.openAskMessageId, inboxMessage.id))
        .where(
          and(
            eq(inboxItem.id, itemId),
            itemVisibleTo(userId),
            eq(inboxItem.status, INBOX_STATUS.OPEN),
            ASK_KEPT_OPEN,
          ),
        ),
    ),
});

/** The member's message on the item under the answer's key that carries an answer, with the answer: what taking the answer back deletes, opening its ask again. */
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

/**
 * The item's last change moved to now, and nothing else of it: what a
 * message on its thread does to the item. Note that a settled item settled
 * before the instant was kept keeps its last change as that instant first,
 * because the change is what a read took it for until now.
 */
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
        })
        .where(eq(inboxItem.id, itemId))
        .returning({ txid: CURRENT_TXID }),
    ),
});

/** The message the member's client wrote under its key on the item, deleted with its files; nothing else of the thread is. */
const deleteMessageRow = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, clientKey: Schema.String }),
  execute: ({ itemId, clientKey }) =>
    Database.use((db) =>
      db
        .delete(inboxMessage)
        .where(and(eq(inboxMessage.itemId, itemId), eq(inboxMessage.clientKey, clientKey))),
    ),
});

/** The member's message under its key deleted, as `deleteMessageRow` deletes it, and who wrote the item's latest message read again. */
function deleteMessage(target: {
  readonly itemId: string;
  readonly clientKey: string;
}): InboxStoreEffect<void> {
  return Effect.andThen(deleteMessageRow(target), rereadLastWriter({ itemId: target.itemId }));
}

/** Which attachment of which item an account reads. */
const AttachmentAskSchema = Schema.Struct({
  userId: Schema.String,
  itemId: Schema.String,
  attachmentId: Schema.String,
});

/** The attachment, a block's picture or an answer's file, where it is the item's and the account reaches the item's task, served as the reader plays a video. */
function attachmentQuery(
  { userId, itemId, attachmentId }: typeof AttachmentAskSchema.Type,
  playable: PlayableVideoType,
) {
  return Database.use((db) =>
    db
      .select(servedColumns(playable))
      .from(attachment)
      .innerJoin(inboxItem, eq(inboxItem.id, attachment.inboxItemId))
      .where(
        and(
          eq(attachment.inboxItemId, itemId),
          eq(attachment.id, attachmentId),
          itemVisibleTo(userId),
        ),
      ),
  );
}

/** The attachment as it was kept: its type and its bytes. */
const findAttachment = SqlSchema.findOneOption({
  Request: AttachmentAskSchema,
  Result: Schema.Struct({ contentType: inboxFileTypeSchema, ...attachmentBodyFields }),
  execute: (ask) => attachmentQuery(ask, PLAYABLE_VIDEO_TYPE.WEBM),
});

/** The attachment as a reader that plays the video given is served it. */
const findServedAttachment = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...AttachmentAskSchema.fields, playable: playableVideoTypeSchema }),
  Result: Schema.Struct({
    contentType: Schema.Union([inboxFileTypeSchema, Schema.Literal(MP4_TYPE)]),
    ...attachmentBodyFields,
  }),
  execute: ({ playable, ...ask }) => attachmentQuery(ask, playable),
});

/**
 * The item written under the agent's key for its post: a new row at
 * revision one, or the standing one written again, its revision moved on,
 * its answer cleared, no ask held open until the post's own message is
 * written, and addressed to the member the post names or to nobody; its id.
 */
const upsertItem = SqlSchema.findOne({
  Request: PostWriteSchema,
  Result: Schema.Struct({ id: Schema.String }),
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
          set: { ...posted, revision: sql`${inboxItem.revision} + 1` },
          setWhere: itemMovesTo(write.status),
        })
        .returning({ id: inboxItem.id }),
    );
  },
});

/**
 * The agent's item under the key that holds an ask open closed with why, its
 * revision moved on and no ask held open; its id, or nothing where the agent
 * has no such item under it, a notice among them. Note that the close moves
 * no last change, as a settle by its task does (`inbox-settle.ts`), because
 * a withdrawn ask asks nothing of the reader, so it must neither make the
 * thread unread again nor lift it to the top of their Inbox.
 */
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
          status: INBOX_STATUS.CLOSED,
          closedReason: reason,
          closedBy: null,
          revision: sql`${inboxItem.revision} + 1`,
          settledAt: now,
          openAskMessageId: null,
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

/** Why an item whose ask a later ask in its chat thread replaced was closed, in the words its reader and its agent read. */
const REPLACED_IN_THREAD = "Asked again later in this thread.";

/** A Manager's chat message, and another of the same chat beside it, each under a name of its own. */
const CHAT_NAMED = alias(managerChatMessage, "chat_named_message");
const CHAT_SIBLING = alias(managerChatMessage, "chat_sibling_message");

/** The thread a chat message stands in: the root it replies in, or its own id where it is the root. */
function chatThreadOf(message: {
  readonly threadRoot: AnyPgColumn;
  readonly id: AnyPgColumn;
}): SQL {
  return sql`coalesce(${message.threadRoot}, ${message.id})`;
}

/**
 * The agent's items still asking whose key is another message of the chat
 * thread the message named stands in, closed as the agent closes one, with
 * why: what an ask posted on that message replaces. Note that both the
 * items and the chat's messages are read under the agent alone, and the
 * items under the account it was started by, so no other chat's or
 * account's item is touched.
 */
const closeThreadAsks = SqlSchema.findAll({
  Request: Schema.Struct({ ...AgentKeySchema.fields, messageId: Schema.String, now: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String, key: Schema.String }),
  execute: ({ userId, agentId, messageId, now }) =>
    Database.use((db) => {
      const siblings = db
        .select({ id: CHAT_SIBLING.id })
        .from(CHAT_SIBLING)
        .innerJoin(
          CHAT_NAMED,
          and(
            eq(CHAT_NAMED.agentId, CHAT_SIBLING.agentId),
            sql`${chatThreadOf(CHAT_NAMED)} = ${chatThreadOf(CHAT_SIBLING)}`,
          ),
        )
        .where(
          and(
            eq(CHAT_NAMED.agentId, agentId),
            eq(CHAT_NAMED.id, messageId),
            ne(CHAT_SIBLING.id, messageId),
          ),
        );

      return db
        .update(inboxItem)
        .set({
          status: INBOX_STATUS.CLOSED,
          closedReason: REPLACED_IN_THREAD,
          closedBy: null,
          revision: sql`${inboxItem.revision} + 1`,
          settledAt: now,
          openAskMessageId: null,
        })
        .where(
          and(
            eq(inboxItem.userId, userId),
            eq(inboxItem.agentId, agentId),
            inArray(inboxItem.key, siblings),
            ASKING,
            itemMovesTo(INBOX_STATUS.CLOSED),
          ),
        )
        .returning({ id: inboxItem.id, key: inboxItem.key });
    }),
});

/** The agent's item under the key, whatever it stands at; nothing where the agent has none under it. */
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

/** Where a read looks: one task's items, any member's agents' alike; one agent's own, under the member who started it; one agent's, as any member of its workspace reads them; or every item of one workspace a member may read. */
const INBOX_SCOPE = {
  TASK: "plan",
  AGENT: "agent",
  AGENT_OF_WORKSPACE: "agent-of-workspace",
  WORKSPACE: "workspace",
} as const;

/** The agents and tasks whose threads a coding agent's read beyond its own keeps to: the App's, itself and its own task, and those reached on its own token, by that token's owner and repository, lowercased. */
const PostersSchema = Schema.Struct({
  ownAgentId: Schema.String,
  ownTaskId: Schema.NullOr(Schema.String),
  token: Schema.optionalKey(Schema.Struct({ ownerId: Schema.String, repository: Schema.String })),
});

/** The posters a coding agent's read beyond its own threads keeps to (`PostersSchema`). */
export type InboxPosters = typeof PostersSchema.Type;

const ScopeSchema = Schema.Struct({
  userId: Schema.String,
  scope: Schema.Literals(Object.values(INBOX_SCOPE)),
  id: Schema.String,
  /** The one workspace the read keeps to, where a coding agent reads beyond its own threads; none for a member's read, which `itemVisibleTo` bounds. */
  workspaceId: Schema.optionalKey(Schema.String),
  /** The agents whose threads it keeps to, where a coding agent reads beyond its own; every poster for a member's read. */
  posters: Schema.optionalKey(PostersSchema),
});

type InboxScope = typeof ScopeSchema.Type;

/** The condition that a row reached on GitHub as its columns say is one the posters admit (`PostersSchema`): the App's, the reader's own, or one of its token's. */
function reachedWithin(
  { token }: InboxPosters,
  row: { readonly access: SQLWrapper; readonly owner: SQLWrapper; readonly repository: SQLWrapper },
  own: SQL | undefined,
) {
  return or(
    eq(row.access, GITHUB_ACCESS.APP),
    own,
    token === undefined
      ? undefined
      : and(eq(row.owner, token.ownerId), eq(sql`lower(${row.repository})`, token.repository)),
  );
}

/** The condition that the task a column names is none, or one the posters admit (`reachedWithin`). */
function taskWithin(posters: InboxPosters, taskId: SQLWrapper) {
  const admitted = queryBuilder
    .select({ one: task.id })
    .from(task)
    .where(
      and(
        eq(task.id, taskId),
        reachedWithin(
          posters,
          { access: task.githubAccess, owner: task.userId, repository: task.repository },
          posters.ownTaskId === null ? undefined : eq(task.id, posters.ownTaskId),
        ),
      ),
    );

  return or(isNull(taskId), exists(admitted));
}

/**
 * The condition that an item was posted by an agent the posters admit, on a
 * task they admit, and stands on such a task itself (`PostersSchema`), read
 * in the statement that selects the items, so a read's settled bound counts
 * only those, and a task's or an agent's reach moving between a check and
 * the read never lets one through.
 */
function postedBy(posters: InboxPosters): SQL {
  const poster = reachedWithin(
    posters,
    {
      access: agentTable.githubAccess,
      owner: agentTable.userId,
      repository: agentTable.repository,
    },
    eq(agentTable.id, posters.ownAgentId),
  );

  const admitted = queryBuilder
    .select({ one: agentTable.id })
    .from(agentTable)
    .where(
      and(eq(agentTable.id, inboxItem.agentId), poster, taskWithin(posters, agentTable.taskId)),
    );

  return sql`(${exists(admitted)} and ${taskWithin(posters, inboxItem.taskId)})`;
}

/** The rows a scope names, kept to its workspace and its posters where it names them. */
function inScope(scope: InboxScope) {
  return and(
    scopeRows(scope),
    scope.workspaceId === undefined ? undefined : eq(inboxItem.organizationId, scope.workspaceId),
    scope.posters === undefined ? undefined : postedBy(scope.posters),
  );
}

/** The rows a scope names: the task's, the agent's, or the workspace's where the account may read them (`itemVisibleTo`), or the agent's own under the account that started it, which its tools read as it acts as itself. */
function scopeRows(scope: InboxScope) {
  switch (scope.scope) {
    case INBOX_SCOPE.TASK:
      return and(eq(inboxItem.taskId, scope.id), itemVisibleTo(scope.userId));
    case INBOX_SCOPE.AGENT_OF_WORKSPACE:
      return and(eq(inboxItem.agentId, scope.id), itemVisibleTo(scope.userId));
    case INBOX_SCOPE.WORKSPACE:
      return and(eq(inboxItem.organizationId, scope.id), itemVisibleTo(scope.userId));
    case INBOX_SCOPE.AGENT:
      return and(eq(inboxItem.agentId, scope.id), eq(inboxItem.userId, scope.userId));
  }
}

/** The order every read keeps: the latest changed first, and by id among those changed at one instant, so two reads of the same rows agree. */
const LATEST_FIRST = [desc(inboxItem.updatedAt), desc(inboxItem.id)] as const;

/** Every open item the scope holds, however long ago it last changed; the open bound per agent keeps these few. */
const findOpenItems = SqlSchema.findAll({
  Request: ScopeSchema,
  Result: InboxRowSchema,
  execute: (scope) =>
    Database.use((db) =>
      db
        .select(inboxColumns(scope.userId))
        .from(inboxItem)
        .where(and(inScope(scope), eq(inboxItem.status, INBOX_STATUS.OPEN)))
        .orderBy(...LATEST_FIRST),
    ),
});

/** Where a settled item stands, as a read that keeps to one names it. */
const SettledStatusSchema = Schema.Literals([INBOX_STATUS.ANSWERED, INBOX_STATUS.CLOSED]);

/** The scope's settled items, the latest changed first, as many as the read carries: those standing where `status` names, or every settled one where it names none. */
const findSettledItems = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ScopeSchema.fields,
    limit: Schema.Number,
    status: Schema.optionalKey(SettledStatusSchema),
  }),
  Result: InboxRowSchema,
  execute: ({ limit, status, ...scope }) =>
    Database.use((db) =>
      db
        .select(inboxColumns(scope.userId))
        .from(inboxItem)
        .where(
          and(
            inScope(scope),
            status === undefined
              ? ne(inboxItem.status, INBOX_STATUS.OPEN)
              : eq(inboxItem.status, status),
          ),
        )
        .orderBy(...LATEST_FIRST)
        .limit(limit),
    ),
});

/** Where one item stands, without what it says: what a held read compares between looks. */
const StampRowSchema = Schema.Struct({
  id: Schema.String,
  revision: Schema.Number,
  status: Schema.Literals(Object.values(INBOX_STATUS)),
  updatedAt: InstantColumnSchema,
  unread: Schema.Boolean,
  waitsOn: Schema.String,
});

/** Where an item stands for the reader: its own stamp, whether it is unread for them, so their marker moving wakes their held reads, and who it waits on, so its task's assignee changing does too. */
function stampColumns(readerId: string) {
  return {
    id: inboxItem.id,
    revision: inboxItem.revision,
    status: inboxItem.status,
    updatedAt: inboxItem.updatedAt,
    unread: unreadFor(readerId),
    waitsOn: WAITS_ON,
  };
}

const findOpenStamps = SqlSchema.findAll({
  Request: ScopeSchema,
  Result: StampRowSchema,
  execute: (scope) =>
    Database.use((db) =>
      db
        .select(stampColumns(scope.userId))
        .from(inboxItem)
        .where(and(inScope(scope), eq(inboxItem.status, INBOX_STATUS.OPEN)))
        .orderBy(...LATEST_FIRST),
    ),
});

const findSettledStamps = SqlSchema.findAll({
  Request: Schema.Struct({ ...ScopeSchema.fields, limit: Schema.Number }),
  Result: StampRowSchema,
  execute: ({ limit, ...scope }) =>
    Database.use((db) =>
      db
        .select(stampColumns(scope.userId))
        .from(inboxItem)
        .where(and(inScope(scope), ne(inboxItem.status, INBOX_STATUS.OPEN)))
        .orderBy(...LATEST_FIRST)
        .limit(limit),
    ),
});

/**
 * The open items on the tasks of the account's workspaces, whichever
 * member's agent posted each, but those that are their agent's turn
 * (`AGENTS_TURN`): the rows the account's live read of what waits names,
 * those on no task, a Manager's, among them; the held reads drop those on
 * no task, since their rows each name a task.
 */
function accountWaiting(userId: string) {
  return and(itemVisibleTo(userId), eq(inboxItem.status, INBOX_STATUS.OPEN), not(AGENTS_TURN));
}

/**
 * How many of a group's items wait on the reader (`waitingOnReader`), as a
 * number rather than a `bigint`. Note that an item whose reminder the reader
 * set for later still counts, because a live read cannot read the clock
 * (`live-statement.ts`), so the reader leaves those out on its own side.
 */
function toDoCount(userId: string): SQL<number> {
  return sql<number>`(count(*) filter (where ${waitingOnReader(userId)}))::int`;
}

/**
 * The settled items still unread that wait on the reader (`WAITS_ON`) in
 * their workspaces, among those they
 * may read (`itemVisibleTo`): what To do lists beside the open items, so
 * their read marks and new messages on those items move the account's
 * cursor as an open item's change does. Note that who it waits on is
 * spelled out against the task joined on the left rather than read through
 * `WAITS_ON`, because the starter's side then reaches the items by the
 * reader's own index (`inbox_item_user_status_updated`) and the assignee's
 * by the task's, where a `coalesce` would read every settled item of their
 * workspaces on each look; an item addressed to someone waits on them
 * alone while they are a member, and one whose task's assignee left on its
 * starter, as `WAITS_ON` reads it.
 */
function accountUnreadSettled(userId: string) {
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
    itemVisibleTo(userId),
    or(
      eq(inboxItem.addresseeId, userId),
      and(or(isNull(inboxItem.addresseeId), addresseeLeft), derived),
    ),
    ne(inboxItem.status, INBOX_STATUS.OPEN),
    unreadFor(userId),
  );
}

const AccountRequestSchema = Schema.Struct({ userId: Schema.String });

/** One open item as the account's read carries it, with its agent as its row names it now. */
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
  unread: Schema.Boolean,
  asking: Schema.Boolean,
  remindAt: Schema.NullOr(Schema.Number),
});

const findWaitingItems = SqlSchema.findAll({
  Request: AccountRequestSchema,
  Result: WaitingRowSchema,
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .select({
          id: inboxItem.id,
          taskId: inboxItem.taskId,
          agentId: inboxItem.agentId,
          agentTitle: agentTable.title,
          agentModel: agentTable.model,
          startedBy: agentTable.userId,
          waitsOn: WAITS_ON,
          title: inboxItem.title,
          revision: inboxItem.revision,
          status: inboxItem.status,
          postedAt: inboxItem.postedAt,
          updatedAt: inboxItem.updatedAt,
          unread: unreadFor(userId),
          asking: ASKING,
          remindAt: remindAtMillisFor(userId),
        })
        .from(inboxItem)
        .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId))
        // Note that an item on no task is left out, because this read's rows each name a task.
        .where(and(isNotNull(inboxItem.taskId), accountWaiting(userId)))
        .orderBy(...LATEST_FIRST),
    ),
});

/** Where every item the account's read names or counts stands: a task's open, and the reader's own settled ones still unread, which its tasks' To do counts. Note that the task is joined on the left, because an item's task column is still nullable. */
const findWaitingStamps = SqlSchema.findAll({
  Request: AccountRequestSchema,
  Result: StampRowSchema,
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .select(stampColumns(userId))
        .from(inboxItem)
        .leftJoin(task, eq(task.id, inboxItem.taskId))
        .where(
          or(
            // Note that an item on no task is left out, because this read's rows each name a task.
            and(isNotNull(inboxItem.taskId), accountWaiting(userId)),
            accountUnreadSettled(userId),
          ),
        )
        .orderBy(...LATEST_FIRST),
    ),
});

/** One task holding items as the account's read lists it: how many, how many are the reader's to do, and when the latest changed. */
const TaskItemsRowSchema = Schema.Struct({
  taskId: Schema.String,
  items: Schema.Number,
  toDo: Schema.Number,
  updatedAt: InstantColumnSchema,
});

/** When a task's latest item changed, which orders the tasks holding items. */
const LATEST_ITEM = max(inboxItem.updatedAt);

/**
 * Every task of the account's workspaces that holds an item, open or
 * settled, whichever member's agent posted it, with how many of them are
 * waiting on the reader (`waitingOnReader`), the task whose item
 * changed latest first.
 */
const findTasksWithItems = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String }),
  Result: TaskItemsRowSchema,
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .select({
          taskId: inboxItem.taskId,
          items: count(),
          toDo: toDoCount(userId),
          updatedAt: LATEST_ITEM,
        })
        .from(inboxItem)
        .where(and(isNotNull(inboxItem.taskId), itemVisibleTo(userId)))
        .groupBy(inboxItem.taskId)
        .orderBy(desc(LATEST_ITEM), desc(inboxItem.taskId)),
    ),
});

/**
 * The tasks the account's read of what waits names, as a select of their
 * ids: every task holding an item the account may read, as its `tasks`
 * statement groups them (`accountInboxLiveStatements`), which the read
 * carries the list's rows of where the live list holds them not.
 */
export function accountInboxTaskIds(userId: string): SQL {
  return queryBuilder
    .select({ taskId: inboxItem.taskId })
    .from(inboxItem)
    .where(and(isNotNull(inboxItem.taskId), itemVisibleTo(userId)))
    .getSQL();
}

/**
 * What waits on the developer across the account, written for Neon Realtime:
 * the same rows, joins, and rule of who may read them as `accountWaitingItems`
 * and `accountInboxTasks`, each item unread or not for the account as they say it, each
 * column under the key `ACCOUNT_INBOX_READ` declares it by and each instant
 * in epoch milliseconds, so a row decodes as the held read's entry does. The order is the reader's to keep, since Realtime keeps none.
 * The account's failed runs are its binding's own (`../live/reads/account-inbox.ts`).
 * An item on no task, a Manager's thread, waits in `items` with a null
 * task, so the Dock counts it as a task's.
 * The parts named for agents with no task, and the automations and agents
 * holding them (`taskless`, `automations`, `agents`), answer no rows, and
 * stand because a released desktop follows them: each still joins its
 * items' agents and their automations, so its columns read as they did,
 * and takes no row.
 */
export function accountInboxLiveStatements(userId: string) {
  const { parts } = ACCOUNT_INBOX_READ;

  const items = liveRowsStatement(
    parts.items,
    {
      ordered: false,
      columns: {
        id: inboxItem.id,
        // Note that the wire reads an item on no task as null (`accountInboxEntrySchema`).
        taskId: sql<string | null>`${inboxItem.taskId}`,
        agentId: inboxItem.agentId,
        agentTitle: agentTable.title,
        agentModel: agentTable.model,
        startedBy: agentTable.userId,
        waitsOn: WAITS_ON,
        title: inboxItem.title,
        revision: inboxItem.revision,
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
        .where(accountWaiting(userId)),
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
        startedBy: agentTable.userId,
        waitsOn: WAITS_ON,
        automationId: outerJoined(automation.id),
        automationName: outerJoined(automation.name),
        repository: agentTable.repository,
        workspaceId: sql<string | null>`${agentTable.organizationId}`,
        title: inboxItem.title,
        revision: inboxItem.revision,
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
        // Note that a grouped item stands on a task (`isNotNull` below).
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
        .where(and(isNotNull(inboxItem.taskId), itemVisibleTo(userId)))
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

  const agents = liveRowsStatement(
    parts.agents,
    {
      ordered: false,
      columns: {
        agentId: agentTable.id,
        agentTitle: agentTable.title,
        agentModel: agentTable.model,
        repository: agentTable.repository,
        automationId: outerJoined(automation.id),
        automationName: outerJoined(automation.name),
        workspaceId: sql<string | null>`${agentTable.organizationId}`,
        items: LIVE_COUNT,
        toDo: toDoCount(userId),
      },
      instants: { updatedAt: sql<Date>`max(${inboxItem.updatedAt})` },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxItem)
        .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId))
        .leftJoin(automation, eq(automation.id, agentTable.automationId))
        .where(sql`false`)
        .groupBy(agentTable.id, automation.id),
  );

  return { items, taskless, tasks, automations, agents };
}

/** A message of an item's thread as its live row declares it, which each of its columns, an expression of the thread's union, is typed to. */
type LiveMessageRow = (typeof SCOPE_INBOX_PARTS.messages.row)["Encoded"];

/** A scope's thread read under its own name, so a message's latest siblings are read beside it. */
const sibling = alias(inboxMessage, "sibling");

/**
 * A scope's items written for Neon Realtime: the same rows, joins, bound,
 * and rule of who may read them as `scopeItems` with `MAX_ITEMS_READ`, and
 * the same columns, whether each is unread for the reader among them, each
 * column under the key `live-wire.ts` reads it by and each instant in epoch
 * milliseconds. The open items and the latest settled ones are one
 * statement, so an item settling moves from one to the other in one change
 * rather than leaving the reader a moment holding neither. The order is the
 * reader's to keep, since Realtime keeps none.
 *
 * Note that each item's thread (`messagesOf` over `THREAD_MESSAGES`), and
 * the files its answer and its messages carried are statements of their own,
 * which the reader joins to the items, rather than lists the item's row
 * aggregates, because `jsonb_agg` and `jsonb_build_object` are only stable
 * and Realtime refuses any function that is not immutable.
 */
function scopeLiveStatements(scope: InboxScope) {
  const latestSettled = queryBuilder
    .select({ id: inboxItem.id })
    .from(inboxItem)
    .where(and(inScope(scope), ne(inboxItem.status, INBOX_STATUS.OPEN)))
    .orderBy(...LATEST_FIRST)
    .limit(INBOX_BOUNDS.MAX_ITEMS_READ);

  return itemsLiveStatements(
    scope.userId,
    and(
      inScope(scope),
      or(eq(inboxItem.status, INBOX_STATUS.OPEN), inArray(inboxItem.id, latestSettled)),
    ),
  );
}

/** The items `read` names, whole as a scope's inbox carries them, with their threads and files, each unread or not for the reader (`scopeLiveStatements`). */
function itemsLiveStatements(readerId: string, read: SQL | undefined) {
  const itemIds = queryBuilder.select({ id: inboxItem.id }).from(inboxItem).where(read);
  const ofItem = eq(sibling.itemId, qualified(inboxMessage, inboxMessage.itemId));

  const latest = queryBuilder
    .select({ id: sibling.id })
    .from(sibling)
    .where(ofItem)
    .orderBy(desc(sibling.createdAt), desc(sibling.id))
    .limit(INBOX_BOUNDS.MAX_MESSAGES_READ);

  const first = queryBuilder
    .select({ id: sibling.id })
    .from(sibling)
    .where(ofItem)
    .orderBy(sibling.createdAt, sibling.id)
    .limit(1);

  // The messages the thread draws: the latest, the first, and the one whose ask is held open.
  const latestMessage = and(
    inArray(inboxMessage.itemId, itemIds),
    or(
      inArray(MESSAGE.id, latest),
      inArray(MESSAGE.id, first),
      inArray(
        MESSAGE.id,
        queryBuilder.select({ id: inboxItem.openAskMessageId }).from(inboxItem).where(read),
      ),
    ),
  );

  const items = liveRowsStatement(
    SCOPE_INBOX_PARTS.items,
    {
      ordered: false,
      columns: {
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
        openAskMessageId: inboxItem.openAskMessageId,
        unread: unreadFor(readerId),
        markedUnread: markedUnreadFor(readerId),
        remindMessageId: remindMessageIdFor(readerId),
      },
      instants: {
        postedAt: inboxItem.postedAt,
        updatedAt: inboxItem.updatedAt,
        ...liveReminderFor(readerId),
        // As `SETTLED_AT` reads it, the instant read at UTC as every live instant is.
        settledAt: sql`coalesce(${inboxItem.settledAt}, case when ${SETTLED} then ${inboxItem.updatedAt} end)`,
      },
    },
    (selection) => queryBuilder.select(selection).from(inboxItem).where(read),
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
        // The key a member's message was sent under, to that member alone, as `storedItem` hands it.
        clientKey: sql<
          string | null
        >`case when ${MESSAGE.userId} = ${readerId} then ${MESSAGE.clientKey} end`,
      },
      instants: { createdAt: sql<Date>`${MESSAGE.createdAt}` },
    },
    (selection) => queryBuilder.select(selection).from(inboxMessage).where(latestMessage),
  );

  const files = liveRowsStatement(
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
        position: attachment.position,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(attachment)
        .where(
          inArray(
            attachment.inboxMessageId,
            queryBuilder.select({ id: MESSAGE.id }).from(inboxMessage).where(latestMessage),
          ),
        ),
  );

  return { items, messages, files };
}

/**
 * Every inbox item the account reaches written for Neon Realtime: where
 * each stands (`stamps`), every open item, every settled one changed,
 * settled, or brought back by the reader's reminder at or after
 * `settledSince`, and the items among those changed at or after
 * `since` whole, with their threads and files, as a scope's inbox carries
 * them (`itemsLiveStatements`). A stamp carries what moves an item without
 * moving its last change: whether it is unread for the reader, who it waits
 * on, and how many messages its thread holds, which a withdrawn message
 * moves. Note that the instants are bound rather than read from the clock,
 * because a live read measures nothing from it, and that a stamp still
 * carries `channelId`, the item's workspace in its place, because a desktop
 * from before the inbox's channels were removed decodes a stamp without it
 * as no stamp: the key goes with the minimum supported desktop version.
 */
export function accountItemsLiveStatements(reader: AccountItemsReader, since: Date) {
  return accountItemsOf(reader, sql`true`, gte(inboxItem.updatedAt, since));
}

/** Whose items an account-wide read carries: the reader's, settled ones since `settledSince`. */
export interface AccountItemsReader {
  readonly userId: string;
  readonly settledSince: Date;
}

/**
 * Every item an account-wide read carries for its reader: those the account
 * may read, and the settled ones by `settledSince`, as `accountItemsLiveStatements` reads
 * them; where a whole answer in pages reads its parents
 * (`../live/reads/inbox-items.ts`).
 */
export function accountItemsCarried({ userId, settledSince }: AccountItemsReader): SQL {
  return (
    and(
      // Every item the account may read, as its read of what waits names them (`accountWaiting`).
      itemVisibleTo(userId),
      withinWindow(userId, settledSince),
    ) ?? sql`true`
  );
}

/**
 * Whether an account-wide read carries an item by its standing: open, or
 * settled and moved at or after `settledSince`. Note that a settled item
 * stands by the latest of its last change, its settling, and the time the
 * reader's reminder brings it back, since a nod on an old notice settles it
 * without moving its last change, and a reminder must find it still carried
 * when it comes back.
 */
function withinWindow(userId: string, settledSince: Date): SQL {
  return (
    or(
      eq(inboxItem.status, INBOX_STATUS.OPEN),
      sql`greatest(${inboxItem.updatedAt}, ${inboxItem.settledAt}, ${remindAtFor(userId)}) >= ${settledSince}`,
    ) ?? sql`true`
  );
}

/**
 * Where a page of the account's older items ends, past which the next
 * reads: its last item's last change, as the text Postgres reads it as so
 * an instant keeps its microseconds, and its id, which breaks a tie.
 */
export interface OlderItemsPast {
  readonly updatedAt: string;
  readonly id: string;
}

/**
 * The items an account-wide read leaves out by the clock alone: those the
 * account may read that its window does
 * not carry (`withinWindow`), so every item the reader may read stands in
 * exactly one of the two.
 */
function accountOlderItems({ userId, settledSince }: AccountItemsReader): SQL {
  return and(itemVisibleTo(userId), not(withinWindow(userId, settledSince))) ?? sql`false`;
}

/** The account's older items past `past`, where it names one. */
function olderItemsPast(reader: AccountItemsReader, past: OlderItemsPast | undefined): SQL {
  const beyond =
    past === undefined
      ? undefined
      : sql`(${inboxItem.updatedAt}, ${inboxItem.id}) < (${past.updatedAt}::timestamptz, ${past.id}::uuid)`;

  return and(accountOlderItems(reader), beyond) ?? sql`false`;
}

/** The order a page of older items stands in: the latest changed first, and by id between those changed at one instant. */
const OLDER_FIRST = [desc(inboxItem.updatedAt), desc(inboxItem.id)] as const;

/** An older item's place in that order, its last change as the text Postgres reads it as. */
const OLDER_PLACE = {
  id: inboxItem.id,
  updatedAt: sql<string>`${inboxItem.updatedAt}::text`.as("updated_at_text"),
};

/** One page of the account's older items: their ids, in the order they stand, and where it ends, which the page after it reads past; none where it is the last. */
export interface OlderItemsPage {
  readonly keys: readonly string[];
  readonly end: OlderItemsPast | undefined;
}

/**
 * The page of the account's older items past `past`, or from the first
 * where it names none, at most `INBOX_OLDER_PAGE_SIZE` of them. It reads
 * one more item than a page holds, so a page that leaves more is told by
 * its length, and ends at its own last item.
 */
export function accountOlderItemsPage(
  reader: AccountItemsReader,
  past: OlderItemsPast | undefined,
): InboxStoreEffect<OlderItemsPage> {
  const read = Database.use((db) =>
    db
      .select(OLDER_PLACE)
      .from(inboxItem)
      .where(olderItemsPast(reader, past))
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

/**
 * The older items among `keys` the account may read, as a statement
 * selects their ids. Note that the keys are a bookmark, never a grant: an
 * item stands only where the rule that found it still keeps it.
 */
export function accountOlderItemsKeyed(reader: AccountItemsReader, keys: readonly string[]): SQL {
  return sql`${queryBuilder
    .select({ id: inboxItem.id })
    .from(inboxItem)
    .where(and(liveKeysBound(inboxItem.id, keys), accountOlderItems(reader)))}`;
}

/**
 * One page of the account's older items (`INBOX_OLDER_READ`), those among
 * `keys` the account may read (`accountOlderItemsKeyed`): each whole, its
 * stamp, its row, and the messages and files its thread draws, as the
 * account-wide read answers an item, so an item the account may not read
 * reads no row.
 */
export function accountOlderItemsPageStatements(
  reader: AccountItemsReader,
  keys: readonly string[],
) {
  return stampsAndItemsOf(
    reader.userId,
    and(liveKeysBound(inboxItem.id, keys), accountOlderItems(reader)),
  );
}

/** The account's items `narrowed` keeps, as `accountItemsLiveStatements` reads them, those `changed` keeps among them whole. */
function accountItemsOf(reader: AccountItemsReader, narrowed: SQL, changed: SQL) {
  const { userId } = reader;
  const carried = and(accountItemsCarried(reader), narrowed);

  return stampsAndItemsOf(userId, carried, and(carried, changed));
}

/** The stamps of the items `stamped` names, and those `whole` names whole, with their threads and files, each as the reader reads it. */
function stampsAndItemsOf(
  userId: string,
  stamped: SQL | undefined,
  whole: SQL | undefined = stamped,
) {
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
        unread: unreadFor(userId),
        waitsOn: WAITS_ON,
        channelId: inboxItem.organizationId,
        messages: sql<number>`(select count(*)::int from ${inboxMessage} where ${qualified(inboxMessage, inboxMessage.itemId)} = ${ITEM_ID})`,
        remindMessageId: remindMessageIdFor(userId),
      },
      instants: { updatedAt: inboxItem.updatedAt, ...liveReminderFor(userId) },
    },
    (selection) => queryBuilder.select(selection).from(inboxItem).where(stamped),
  );

  return { stamps, ...itemsLiveStatements(userId, whole) };
}

/** The tables whose moved rows name the tasks and agents whose items they move. */
const ITEM_NAMERS = [inboxMessageSync, inboxItemReadSync, attachmentSync, taskSync, agentSync];

/**
 * The items what moved could move: their own rows, those of a task or an
 * agent a moved message, read mark, file, task, or agent names, and those
 * naming a moved member, as their starter, answerer, closer, addressee, or
 * task's assignee, or as the author of one of their messages.
 */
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
    ) ?? sql`false`
  );
}

/**
 * The account's inbox items narrowed to those what moved past a reader's
 * sync id could move, every part of them, `stamps` among them, and each
 * moved item whole with its thread's messages and files, which the reader
 * takes in place of what it holds of the item.
 */
export function accountItemsDeltaStatements(reader: AccountItemsReader, moved: SyncMoved) {
  return accountItemsOf(reader, movedItems(moved), sql`true`);
}

/**
 * One page of the account's inbox items, as `accountItemsLiveStatements`
 * reads them whole, narrowed to the items `keys` names: their stamps, and
 * those changed at or after `since` whole, with their threads and files.
 */
export function accountItemsPageStatements(
  reader: AccountItemsReader,
  since: Date,
  keys: readonly string[],
) {
  return accountItemsOf(reader, liveKeysIn(inboxItem.id, keys), gte(inboxItem.updatedAt, since));
}

/** A jsonb value as an array of its elements, none where it is no array, so a message of another shape reads as offering no words rather than failing the statement. */
function jsonArray(value: SQL): SQL {
  return sql`(case when jsonb_typeof(${value}) = 'array' then ${value} else '[]'::jsonb end)`;
}

/** Whether any text element of a jsonb array holds `pattern`. */
function anyTextHolding(array: SQL, pattern: string): SQL {
  return sql`exists (select 1 from jsonb_array_elements_text(${jsonArray(array)}) as said(words) where said.words ilike ${pattern})`;
}

/** Whether any object of a jsonb array holds `pattern` in what `words` reads of it, which names the object `each`. */
function anyObjectHolding(array: SQL, words: (each: SQL) => SQL): SQL {
  return sql`exists (select 1 from jsonb_array_elements(${jsonArray(array)}) as listed(each) where ${words(sql`listed.each`)})`;
}

/** The words a boolean form value reads as, as `fieldValueWords` writes them, which no jsonb text of it holds. */
const BOOLEAN_WORDS = { TRUE: fieldValueWords(true), FALSE: fieldValueWords(false) } as const;

/** Whether a form value that is a boolean reads as words holding `pattern` (`BOOLEAN_WORDS`). */
function booleanValueHolding(value: SQL, pattern: string): SQL {
  return sql`(jsonb_typeof(${value}) = 'boolean' and (case when ${value} = 'true'::jsonb then ${BOOLEAN_WORDS.TRUE} else ${BOOLEAN_WORDS.FALSE} end) ilike ${pattern})`;
}

/**
 * Characters jsonb's text may write escaped, a quote, a backslash, or a
 * control character, so a word holding one is found in a path but not in the text.
 */
const JSON_ESCAPED = /["\\\p{Cc}]/u;

/**
 * Whether a jsonb value's whole text holds `pattern`, which it does wherever
 * any path of it does: a cheap guard before its arrays are unpacked. Note
 * that a token holding a character the text escapes (`JSON_ESCAPED`) takes
 * no guard, since its text would hold the escape rather than the character.
 */
function jsonTextMayHold(value: SQL, token: string, pattern: string): SQL {
  return JSON_ESCAPED.test(token) ? sql`true` : sql`(${value}::text ilike ${pattern})`;
}

/**
 * The condition that the message a statement reads holds `pattern` in what
 * it says, as the client's search reads a message (`inboxItemWords`): its
 * text; its ask's words, a decision's options and the trade-off under each,
 * a to-do's steps, and a form's field labels and a select's options, for an
 * ask of a type this build knows; and its answer's choices and each value's
 * label and words. Each is read from its own path in the jsonb, never the
 * whole of it, so a key, an id, or a type matches nothing.
 *
 * Note that each jsonb path is read only once the whole of its jsonb's
 * text holds the pattern (`jsonTextMayHold`), because a word any path
 * holds its text holds too, but for a boolean value's words, read apart, and the text is read in a scan where unpacking
 * every message's arrays is not: some four times as slow on the account
 * measured.
 *
 * Note too that the text and the steps are matched as stored, their markdown
 * and files' markers included, where the client reads the plain words they
 * draw (`plainWords`, `markersAsNames`), since SQL cannot read markdown as
 * the client does and no column keeps the plain words. So a word only a
 * link's address, a fence's language, or a marker's lead holds is found
 * too, which costs one of the search's hits and no more, because a client
 * runs its own search (`searchedItem`) over the hits it joins, and a word a
 * mark or an escape breaks (`foo**bar**` searched as "foobar") is not.
 */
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

  // A value that is no boolean is read as its own text, as `fieldValueWords` reads it.
  const answered = sql`(
    ${anyTextHolding(sql`(${answers} -> 'choices')`, pattern)}
    or ${anyObjectHolding(values, (each) => sql`(${each} ->> 'label' ilike ${pattern} or (jsonb_typeof(${each} -> 'value') <> 'boolean' and ${each} -> 'value' #>> '{}' ilike ${pattern}))`)}
  )`;

  // Note that a boolean's words stand in no jsonb text, so they are read past the guard, and only for a word they can hold.
  const yesOrNo = Object.values(BOOLEAN_WORDS).some((words) => words.includes(token))
    ? anyObjectHolding(values, (each) => booleanValueHolding(sql`(${each} -> 'value')`, pattern))
    : sql`false`;

  return sql`(${inboxMessage.text} ilike ${pattern} or (${jsonTextMayHold(ask, token, pattern)} and ${asked}) or (${jsonTextMayHold(answers, token, pattern)} and ${answered}) or ${yesOrNo})`;
}

/**
 * The condition that the item a statement reads holds `token` in its
 * title, in a message of its thread (`messageHolding`), or in its holder's
 * name: its task's, or, for an item on no task, the name its agent is shown
 * by, as the client's search reads an item's words beside its holder's
 * (`inboxItemWords`, `holderName`). Note that every message of the thread is
 * read, where a client holds only the messages its thread draws.
 */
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

/**
 * The inbox items a search's `query` finds, by id, the latest changed first:
 * every item the account may read (`itemVisibleTo`), of any age, every word of the query (`searchTokens`, as
 * the client splits one) held by its title, its thread, or its holder's name
 * (`itemHolding`), each word by any of them, at most `INBOX_SEARCH_LIMIT`. A
 * query of no words finds none, and reads nothing. Note that the words are
 * bound as parameters, never written into the statement's text, so a span
 * naming the statement names no word searched; and that the text is matched
 * by a scan of the reader's items' messages, with no index of its own, which
 * is why it is read once, by the read's `serve`, rather than within each of
 * its parts' statements.
 */
export function findInboxSearchHits(
  userId: string,
  query: string,
): InboxStoreEffect<readonly string[]> {
  const tokens = searchTokens(query);

  if (tokens.length === 0) return Effect.succeed([]);

  return Effect.map(findSearchHits({ userId, tokens }), (rows) => rows.map((row) => row.id));
}

const findSearchHits = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    tokens: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, tokens }) =>
    Database.use((db) =>
      db
        .select({ id: inboxItem.id })
        .from(inboxItem)
        .where(and(itemVisibleTo(userId), ...tokens.map(itemHolding)))
        .orderBy(...LATEST_FIRST)
        .limit(INBOX_SEARCH_LIMIT),
    ),
});

/**
 * The inbox items a search found (`findInboxSearchHits`), written for a
 * live read as the account's inbox items are (`accountItemsLiveStatements`):
 * each with its stamp, and whole, with its thread and files, read again on
 * the rule of who may read an item, so an id the account does not reach is
 * never answered.
 */
export function inboxSearchStatements(userId: string, found: readonly string[]) {
  return stampsAndItemsOf(userId, and(itemVisibleTo(userId), liveKeysBound(inboxItem.id, found)));
}

/** One plan's inbox written for Neon Realtime, as `taskInboxItems` reads it. */
export function taskInboxLiveStatements(userId: string, taskId: string) {
  return scopeLiveStatements({ userId, scope: INBOX_SCOPE.TASK, id: taskId });
}

/** One agent's inbox written for Neon Realtime, as `memberAgentInboxItems` reads it. */
export function memberAgentInboxLiveStatements(userId: string, agentId: string) {
  return scopeLiveStatements({ userId, scope: INBOX_SCOPE.AGENT_OF_WORKSPACE, id: agentId });
}

/** The scope's items: every open one, then the latest settled ones up to the limit, the two read at once, each of the member `keysFor` names carrying the key it was sent under (`storedItem`). */
function scopeItems(
  scope: InboxScope,
  settledLimit: number,
  keysFor?: string,
  standing?: InboxStatus,
): InboxStoreEffect<readonly InboxItem[]> {
  // Note that a read keeping to one standing filters before the settled bound, so the latest of that standing are read however many of another changed since.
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
  Request: Schema.Struct({ userId: Schema.String, itemId: Schema.String }),
  Result: InboxRowSchema,
  execute: ({ userId, itemId }) =>
    Database.use((db) =>
      db
        .select(inboxColumns(userId))
        .from(inboxItem)
        .where(and(eq(inboxItem.id, itemId), itemVisibleTo(userId))),
    ),
});

/** Where an item the account may read stands: its agent, its task, none for an item on no task, and its workspace. */
const findItemHome = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, itemId: Schema.String }),
  Result: Schema.Struct({
    agentId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    workspaceId: Schema.String,
  }),
  execute: ({ userId, itemId }) =>
    Database.use((db) =>
      db
        .select({
          agentId: inboxItem.agentId,
          taskId: inboxItem.taskId,
          workspaceId: inboxItem.organizationId,
        })
        .from(inboxItem)
        .where(and(eq(inboxItem.id, itemId), itemVisibleTo(userId))),
    ),
});

/** The item by its id alone, read for the reader named where the caller has reached it already. */
const findItemOf = SqlSchema.findOneOption({
  Request: Schema.Struct({ readerId: Schema.String, itemId: Schema.String }),
  Result: InboxRowSchema,
  execute: ({ readerId, itemId }) =>
    Database.use((db) =>
      db.select(inboxColumns(readerId)).from(inboxItem).where(eq(inboxItem.id, itemId)),
    ),
});

/** The account, task, and workspace an item stands under, which its attachments are written under too; no task for an item on none. */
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

/** The item's scope, read where the caller has just written the item, so a missing row is a broken contract. */
function itemScope(request: { readonly itemId: string }) {
  return findItemScope(request).pipe(Effect.catchTag("NoSuchElementError", Effect.die));
}

/** A marker's column as the row an insert would have written, which an upsert's update takes. */
function excluded(column: AnyPgColumn): SQL {
  return sql`excluded.${sql.identifier(column.name)}`;
}

/**
 * A read written over a marker that stands: read through the later of the
 * two changes, and no longer marked unread. Note that it
 * never moves a marker back, because the change a read selected may be
 * older than one a write of the member's own, such as their answer,
 * recorded while the read waited on the marker's lock.
 */
const READ_ON = {
  readThrough: sql`greatest(${inboxItemRead.readThrough}, ${excluded(inboxItemRead.readThrough)})`,
  markedUnread: false,
};

/**
 * Whether a read moves the marker that stands: it was marked unread, or the
 * read reaches a later change than it had read through. Note that a read
 * never touches a reminder, so opening an item in the Reminders list
 * leaves its reminder standing.
 */
const READ_MOVES = sql`${inboxItemRead.markedUnread} or ${inboxItemRead.readThrough} is null or ${inboxItemRead.readThrough} < ${excluded(inboxItemRead.readThrough)}`;

const ReaderItemSchema = Schema.Struct({ userId: Schema.String, itemId: Schema.String });

const MarkedSchema = Schema.Struct({ itemId: Schema.String, txid: Schema.String });

/**
 * The member's marker on the item read through its last change, where the
 * account reaches the item; nothing where the marker already read through
 * that change or a later one and was not marked unread, so a read already
 * standing writes no row.
 */
const upsertRead = SqlSchema.findOneOption({
  Request: ReaderItemSchema,
  Result: MarkedSchema,
  execute: ({ userId, itemId }) =>
    Database.use((db) =>
      db
        .insert(inboxItemRead)
        .select(
          db
            .select({
              itemId: inboxItem.id,
              userId: sql<string>`${userId}::text`.as(inboxItemRead.userId.name),
              readThrough: inboxItem.updatedAt,
              markedUnread: sql<boolean>`false`.as(inboxItemRead.markedUnread.name),
            })
            .from(inboxItem)
            .where(and(eq(inboxItem.id, itemId), itemVisibleTo(userId))),
        )
        .onConflictDoUpdate({
          target: [inboxItemRead.itemId, inboxItemRead.userId],
          set: READ_ON,
          setWhere: READ_MOVES,
        })
        .returning({ itemId: inboxItemRead.itemId, txid: CURRENT_TXID }),
    ),
});

/** The member's marker on the item marked unread, where the account reaches the item; nothing where it stands marked already. */
const upsertUnread = SqlSchema.findOneOption({
  Request: ReaderItemSchema,
  Result: MarkedSchema,
  execute: ({ userId, itemId }) =>
    Database.use((db) =>
      db
        .insert(inboxItemRead)
        .select(
          db
            .select({
              itemId: inboxItem.id,
              userId: sql<string>`${userId}::text`.as(inboxItemRead.userId.name),
              markedUnread: sql<boolean>`true`.as(inboxItemRead.markedUnread.name),
            })
            .from(inboxItem)
            .where(and(eq(inboxItem.id, itemId), itemVisibleTo(userId))),
        )
        .onConflictDoUpdate({
          target: [inboxItemRead.itemId, inboxItemRead.userId],
          set: { markedUnread: true },
          setWhere: sql`not ${inboxItemRead.markedUnread}`,
        })
        .returning({ itemId: inboxItemRead.itemId, txid: CURRENT_TXID }),
    ),
});

/**
 * The member's marker on the item reminding them at the instant over its
 * last change, or, where none is named, its reminder canceled, where
 * the account reaches the item. Note that it leaves whether the item is
 * read alone: a marker it makes reads through no change and is marked
 * unread by no one, which reads the item as having none does
 * (`unreadFor`). A change after it ends the reminder (`remindAtFor`). A
 * reminder canceled is none, so the item stands where it stood before it
 * was set, never as come due; a cancel naming the instant the reminder it
 * saw came due at (`dueAt`) writes nothing where the marker holds another,
 * so a reminder set again since stands. A reminder set on a message of the
 * item's thread names it, and one set on a message of no such thread
 * writes nothing, as an item the account does not reach does.
 */
const upsertReminder = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    itemId: Schema.String,
    until: Schema.NullOr(Schema.Date),
    messageId: Schema.NullOr(Schema.String),
    dueAt: Schema.NullOr(Schema.Date),
  }),
  Result: MarkedSchema,
  execute: ({ userId, itemId, until, messageId, dueAt }) =>
    Database.use((db) =>
      db
        .insert(inboxItemRead)
        .select(
          db
            .select({
              itemId: inboxItem.id,
              userId: sql<string>`${userId}::text`.as(inboxItemRead.userId.name),
              remindAt:
                sql<Date | null>`${until === null ? null : until.toISOString()}::timestamptz`.as(
                  inboxItemRead.remindAt.name,
                ),
              remindThrough: (until === null
                ? sql<Date | null>`null::timestamptz`
                : sql<Date | null>`${inboxItem.updatedAt}`
              ).as(inboxItemRead.remindThrough.name),
              remindMessageId: sql<string | null>`${messageId}::text`.as(
                inboxItemRead.remindMessageId.name,
              ),
            })
            .from(inboxItem)
            .where(
              and(
                eq(inboxItem.id, itemId),
                itemVisibleTo(userId),
                messageId === null
                  ? undefined
                  : sql`exists (select 1 from ${inboxMessage} where ${qualified(inboxMessage, inboxMessage.itemId)} = ${ITEM_ID} and ${qualified(inboxMessage, inboxMessage.id)}::text = ${messageId})`,
              ),
            ),
        )
        .onConflictDoUpdate({
          target: [inboxItemRead.itemId, inboxItemRead.userId],
          set: {
            remindAt: excluded(inboxItemRead.remindAt),
            remindThrough: excluded(inboxItemRead.remindThrough),
            remindMessageId: excluded(inboxItemRead.remindMessageId),
          },
          ...(until === null && dueAt !== null
            ? { setWhere: eq(inboxItemRead.remindAt, dueAt) }
            : undefined),
        })
        .returning({ itemId: inboxItemRead.itemId, txid: CURRENT_TXID }),
    ),
});

/** Whether the item is unread for the member, where the account reaches it. */
const findReaderUnread = SqlSchema.findOneOption({
  Request: ReaderItemSchema,
  Result: Schema.Struct({ unread: Schema.Boolean }),
  execute: ({ userId, itemId }) =>
    Database.use((db) =>
      db
        .select({ unread: unreadFor(userId) })
        .from(inboxItem)
        .where(and(eq(inboxItem.id, itemId), itemVisibleTo(userId))),
    ),
});

/** The item's id, where the account reaches it. */
const findReachedItem = SqlSchema.findOneOption({
  Request: ReaderItemSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, itemId }) =>
    Database.use((db) =>
      db
        .select({ id: inboxItem.id })
        .from(inboxItem)
        .where(and(eq(inboxItem.id, itemId), itemVisibleTo(userId))),
    ),
});

/** Every item the account's Inbox lists that is unread for it, with a reminder or not, in the one workspace named or in all of them, marked read through its last change: the markers moved, which leaves out one a write of the member's own moved further meanwhile. */
const upsertAllRead = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, workspaceId: Schema.NullOr(Schema.String) }),
  Result: MarkedSchema,
  execute: ({ userId, workspaceId }) =>
    Database.use((db) =>
      db
        .insert(inboxItemRead)
        .select(
          db
            .select({
              itemId: inboxItem.id,
              userId: sql<string>`${userId}::text`.as(inboxItemRead.userId.name),
              readThrough: inboxItem.updatedAt,
              markedUnread: sql<boolean>`false`.as(inboxItemRead.markedUnread.name),
            })
            .from(inboxItem)
            .where(
              and(
                itemVisibleTo(userId),
                workspaceId === null ? undefined : eq(inboxItem.organizationId, workspaceId),
                unreadFor(userId),
              ),
            ),
        )
        .onConflictDoUpdate({
          target: [inboxItemRead.itemId, inboxItemRead.userId],
          set: READ_ON,
          setWhere: READ_MOVES,
        })
        .returning({ itemId: inboxItemRead.itemId, txid: CURRENT_TXID }),
    ),
});

/**
 * The item answered where it stands open at the revision named, holding
 * open the ask named, and no ask held open once it is; its id and the
 * transaction that wrote it, or nothing where it does not stand so.
 */
const answerItem = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    itemId: Schema.String,
    revision: Schema.Number,
    askId: Schema.String,
    answerKey: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ userId, itemId, revision, askId, answerKey, now }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({
          status: INBOX_STATUS.ANSWERED,
          answerKey,
          answeredBy: userId,
          settledAt: now,
          updatedAt: now,
          openAskMessageId: null,
        })
        .where(
          and(
            eq(inboxItem.id, itemId),
            itemVisibleTo(userId),
            eq(inboxItem.revision, revision),
            eq(inboxItem.openAskMessageId, askId),
            itemMovesTo(INBOX_STATUS.ANSWERED),
          ),
        )
        .returning({ id: inboxItem.id, txid: CURRENT_TXID }),
    ),
});

/**
 * The notice settled by a member's nod, Got it, or by their message on its
 * thread: answered under the nod's or the message's own key, so a nod sent
 * again finds the one it made and a hand-off that fails takes it back
 * (`withdrawInboxAnswer`, `withdrawInboxMessage`); its id and the
 * transaction that wrote it, or nothing where the item is no open notice
 * the member reaches at the revision they were shown, so a nod on what came
 * before never settles a notice posted since. Note that it moves the item's
 * settled instant and not its last change, because a nod (which opening a
 * notice sends) writes nothing on the thread: the row keeps the age of what
 * was last written there, and the item neither climbs the list nor reads
 * unread again for every other member.
 */
const acknowledgeNotice = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    itemId: Schema.String,
    revision: Schema.Number,
    answerKey: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ userId, itemId, revision, answerKey, now }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({
          status: INBOX_STATUS.ANSWERED,
          answerKey,
          answeredBy: userId,
          settledAt: now,
          openAskMessageId: null,
        })
        .where(
          and(
            eq(inboxItem.id, itemId),
            itemVisibleTo(userId),
            eq(inboxItem.revision, revision),
            itemMovesTo(INBOX_STATUS.ANSWERED),
            NOTICE,
          ),
        )
        .returning({ id: inboxItem.id, txid: CURRENT_TXID }),
    ),
});

/** The item as the reader named reads it, by its id alone, where the caller has just written it, so a missing row is a broken contract. */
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

/** The message written, or the database breaking its contract where a message that names no key found one standing under it. */
function writtenMessage(
  message: typeof MessageWriteSchema.Type,
): InboxStoreEffect<{ readonly id: string }> {
  return insertMessage(message).pipe(
    Effect.flatMap(Effect.fromOption),
    Effect.catchTag("NoSuchElementError", Effect.die),
  );
}

/** The address a picture of the item's is written by in a message's words, by the picture's id. */
type PictureAddress = (pictureId: string) => string;

/**
 * The agent's words with each picture's path written as the address of the
 * file it was kept as, by the picture's id; a picture standing in code, or
 * naming a path no picture was handed in for, stands as written.
 */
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

/**
 * The item closed by the member without an answer where it is open at the
 * revision named, under the key their client sent the close with, kept
 * where an answer's is, so a close sent again finds the one it made and a
 * close taken back finds its own, and no ask held open; its id and the
 * transaction that wrote it, or nothing where it is not open there.
 */
const memberCloseItem = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    itemId: Schema.String,
    revision: Schema.Number,
    closeKey: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ userId, itemId, revision, closeKey, now }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({
          status: INBOX_STATUS.CLOSED,
          answerKey: closeKey,
          closedBy: userId,
          closedReason: null,
          settledAt: now,
          updatedAt: now,
          openAskMessageId: null,
        })
        .where(
          and(
            eq(inboxItem.id, itemId),
            itemVisibleTo(userId),
            eq(inboxItem.revision, revision),
            itemMovesTo(INBOX_STATUS.CLOSED),
          ),
        )
        .returning({ id: inboxItem.id, txid: CURRENT_TXID }),
    ),
});

/** What a post writes on the item: its title, and whether the agent is to hear the answer to its `do` ask. */
interface PostView {
  readonly title: string;
  readonly needsReply: boolean;
}

/** One picture a post keeps as a file of its message, already in the Blob store under the id its ask's options name it by: its file's own name, its type, and its bytes. */
export interface PostPicture extends StoredInboxImage {
  readonly name: string;
}

/**
 * One file the agent's words name by its path in the agent's sandbox, as
 * the caller read it there: the path as written, its file's own name, its
 * type, and its bytes, in the store already where its sandbox uploaded
 * them, or a picture already kept, copied, whose bytes the store puts. A
 * picture is drawn where the words name it; a PDF the caller has cut out of
 * the words, so its path names nothing there, and it is kept as a file of
 * the message alone.
 */
export interface InboxBodyPicture extends MessageFileToKeep {
  readonly path: string;
}

/** A post as the store writes it: the item's key, its view, the words of the agent's message, the ask the message ends with, and the message's pictures. */
interface PostWrite {
  readonly key: string;
  readonly view: PostView;
  /** The message's words, its pictures written by the addresses the item gives them. */
  readonly body: (addressOf: PictureAddress) => string;
  readonly ask: InboxAsk | undefined;
  /** The message's files: the files its words name, then those its ask's options carry. */
  readonly pictures: readonly MessageFile[];
  readonly addresseeId: string | null;
}

/** The agent's workspace as its locked row names it: its id, which the item's rows are written under, and the step its links name it by. */
interface LockedWorkspace {
  readonly organizationId: string;
  readonly workspaceStep: string;
}

/** The item as its link names it: under its agent, whichever task it works on, whose reader finds the task by the agent. */
function itemPlace(agent: InboxAgent, itemId: string): InboxItemPlace {
  return { kind: LINK_DESTINATION.INBOX_ITEM, agentId: agent.agentId, itemId };
}

/** The address each picture of the item is written by in a message's words (`inbox-attachment-link.ts`). */
function pictureAddressOf(
  agent: InboxAgent,
  workspace: LockedWorkspace,
  itemId: string,
): PictureAddress {
  const place = itemPlace(agent, itemId);

  return (pictureId) => inboxAttachmentAddress(place, pictureId, workspace.workspaceStep);
}

/** A picture a post's words name by its path, as the store writes it: in the Blob store, under the id it was stored under. */
interface PathFile extends MessageFile {
  readonly path: string;
}

/** Pictures handed in by the paths the agent's words name them by, as a post keeps them: each under the id it was stored under, and the id of the first each path names. */
interface PicturesByPath {
  readonly kept: readonly MessageFile[];
  readonly idOf: (path: string) => string | undefined;
}

/** The pictures handed in, each under the id it was stored under, found by the path the agent's words name it by. */
function picturesByPath(pictures: readonly PathFile[]): PicturesByPath {
  const kept = pictures.map(({ path: _path, ...picture }) => picture);
  const ids = new Map<string, string>();

  for (const picture of pictures) {
    if (!ids.has(picture.path)) ids.set(picture.path, picture.stored.id);
  }

  return { kept, idOf: (path) => ids.get(path) };
}

/** The pictures a post's words name, each put in the Blob store where it is not there already. */
function pathFilesOf(
  pictures: readonly InboxBodyPicture[],
): Effect.Effect<readonly PathFile[], BlobStoreFailure, AttachmentUploads> {
  return Effect.forEach(pictures, (picture) =>
    Effect.map(messageFileOf(picture), (file) => ({ ...file, path: picture.path })),
  );
}

/** An item whose open ask a later ask in its chat thread replaced: its id, and the key its agent names it by, the message it stands on. */
interface ReplacedAsk {
  readonly id: string;
  readonly key: string;
}

/** A post as the store wrote it: the item as its agent's starter reads it, and the items whose open asks it replaced. */
export interface InboxThreadPosted {
  readonly item: InboxItem;
  readonly replaced: readonly ReplacedAsk[];
}

/**
 * Every item of the agent's keyed by another message of the chat thread
 * the message named stands in, and still asking, closed with why, and the
 * ask it held open replaced, as a later ask on one item replaces its
 * earlier one: a thread holds one open ask. Nothing where the message is
 * no message of the agent's chat. Note that it runs in its caller's
 * transaction, under the lock on the agent.
 */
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
        settleOpenAsks({
          itemId: id,
          except: null,
          status: INBOX_ASK_STATUS.REPLACED,
          withdrawnReason: null,
          withdrawnAt: null,
        }),
      { discard: true },
    );

    return replaced;
  });
}

/**
 * The columns a post writes on the item, which it opens: an ask's, with
 * whether its agent waits on the answer; a notice's, which asks nothing and
 * waits on the developer's nod alone, which the agent never hears.
 */
function postColumns(view: PostView, ask: InboxAsk | undefined) {
  const needsReply = ask === undefined ? false : view.needsReply;

  return { title: view.title, needsReply, status: INBOX_STATUS.OPEN, settledAt: null } as const;
}

/**
 * A post written on the agent's locked row's workspace: the item under its
 * key written for it, the agent's message with the
 * post's words and its ask written on the thread, every ask the thread held
 * open before replaced, the new one held open, and the message's pictures
 * kept as its files, and where it asks, every ask the agent's items keyed by
 * other messages of its chat thread held open replaced
 * (`replaceThreadAsksIn`); the item as its agent's starter then reads it,
 * and those it replaced.
 */
function keepPost(
  agent: InboxAgent,
  workspace: LockedWorkspace,
  post: PostWrite,
  now: Date,
): InboxStoreEffect<InboxThreadPosted> {
  const { organizationId } = workspace;

  return Effect.gen(function* () {
    const { id: itemId } = yield* upsertItem({
      ...agent,
      organizationId,
      key: post.key,
      ...postColumns(post.view, post.ask),
      addresseeId: post.addresseeId,
      now,
    }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

    const ask = post.ask === undefined ? null : { ...post.ask, status: INBOX_ASK_STATUS.OPEN };

    const message = yield* writtenMessage({
      itemId,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      userId: null,
      text: post.body(pictureAddressOf(agent, workspace, itemId)),
      ask,
      answers: null,
      addresseeId: post.addresseeId,
      clientKey: null,
      now,
    });

    yield* settleOpenAsks({
      itemId,
      except: message.id,
      status: INBOX_ASK_STATUS.REPLACED,
      withdrawnReason: null,
      withdrawnAt: null,
    });

    if (ask !== null) yield* holdAsk({ itemId, messageId: message.id });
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

/** A post as the tool from version 5 writes one: the item's key, its title where the post names one, the agent's words in Markdown, the ask they end with, if any, and whether the agent is to hear the answer. */
interface InboxThreadPost {
  readonly key: string;
  /** The item's title; absent keeps the title of the item standing under the key, which a first post must name. */
  readonly title?: string | undefined;
  readonly body: string;
  readonly ask?: InboxAsk | undefined;
  readonly needsReply?: boolean | undefined;
  /** The member of the agent's workspace the post is addressed to, whom it waits on (`WAITS_ON`); absent addresses it to nobody. */
  readonly addresseeId?: string | undefined;
}

/**
 * Whom the post waits on, read under the lock on its agent: the member it
 * is addressed to, refused where they are no member of the agent's
 * workspace, or one who may
 * not read the thread, since its agent or its task is hidden from them
 * (`agentVisibleTo`, which `itemVisibleTo` reads alike). Note that an ask
 * addressed to someone who never sees it would wait on them unseen.
 */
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
      const sees = yield* findReachedAgent({ userId: post.addresseeId, agentId: agent.agentId });

      if (Option.isNone(sees)) return Result.fail(INBOX_POST_REFUSAL.ADDRESSEE_CANNOT_SEE);
    }

    return Result.succeed({ addresseeId: post.addresseeId ?? null });
  });
}

/** The thread's open ask addressed to the member a follow-up names, whom it then waits on. */
const updateItemAddressee = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, addresseeId: Schema.String }),
  execute: ({ itemId, addresseeId }) =>
    Database.use((db) => db.update(inboxItem).set({ addresseeId }).where(eq(inboxItem.id, itemId))),
});

/**
 * The open ask of the thread a follow-up names an addressee for addressed
 * to that member; left as it stands where it names none, since a follow-up
 * replaces no ask.
 */
function replaceItem(
  itemId: string,
  place: { readonly addresseeId: string | null },
): InboxStoreEffect<void> {
  return place.addresseeId === null
    ? Effect.void
    : updateItemAddressee({ itemId, addresseeId: place.addresseeId });
}

/**
 * The agent's words that ask nothing written as its message on the thread
 * of its item standing under the key, as its reply is, with the pictures
 * they name kept as the message's files and written by their addresses;
 * the item as its agent's starter then reads it.
 */
function followUp(
  agent: InboxAgent,
  workspace: LockedWorkspace,
  itemId: string,
  post: InboxThreadPost,
  pictures: readonly PathFile[],
): InboxStoreEffect<InboxItem> {
  return Effect.suspend(() => {
    const { kept, idOf } = picturesByPath(pictures);
    const text = withPictureAddresses(post.body, idOf, pictureAddressOf(agent, workspace, itemId));

    const writer = {
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      addresseeId: post.addresseeId ?? null,
    } as const;

    return writeInboxMessage(agent.userId, itemId, writer, text, kept);
  }).pipe(
    // The item was found under the lock on its agent, so a message that finds none is a broken contract.
    Effect.flatMap(Effect.fromOption),
    Effect.catchTag("NoSuchElementError", Effect.die),
    Effect.map((written) => written.item),
  );
}

/**
 * The agent's post written, as the tool from version 5 posts one: its
 * words in Markdown, and the ask they end with, if any. The pictures are
 * those the words name by their paths in the agent's sandbox, read by the
 * caller, each kept as a file of the agent's message under an id minted
 * here, its path in the words written as its address; the files its ask's
 * options carry follow them, under the ids the caller minted and the ask
 * names them by, and are written only with an ask. A post that asks is
 * written as `keepPost` writes one; it is refused where the agent would hold more open
 * asks than the bound, and a notice where it would hold more open notices
 * than the same bound. A post that asks nothing on a thread whose ask
 * still stands open is a message on it, as the agent's reply is, which
 * moves nothing of the item but its last change, and the addressee it
 * names, if any; on any other thread, or
 * under a key with no item, it is written as `keepPost` writes one, the
 * item a notice waiting on the developer's nod again. A post naming no title
 * keeps the standing item's, read under the same lock; refused where no
 * item stands under the key, which a first post opens and must name. A post
 * written as `keepPost` writes one waits on the member it is addressed
 * to, or on whoever `WAITS_ON` derives where it names none; refused where
 * the member is not in the agent's workspace. Refused where the agent is no longer the
 * account's.
 */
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

/** A post written as `postInboxThread` writes one, answered with the items whose open asks it replaced beside the item (`replaceThreadAsksIn`). */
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

/** A post written, as `postInboxThread` writes one, its files already in the Blob store. */
function postThreadWrite(
  agent: InboxAgent,
  post: InboxThreadPost,
  pictures: readonly PathFile[],
  optionFiles: readonly MessageFile[],
): InboxStoreEffect<Result.Result<InboxThreadPosted, InboxPostRefusal>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const locked = yield* lockAgent(agent);

        if (Option.isNone(locked)) return Result.fail(INBOX_POST_REFUSAL.NO_AGENT);
        const standing = yield* findAgentItem({ ...agent, key: post.key });
        const placed = yield* placeOf(agent, locked.value, post);

        if (Result.isFailure(placed)) return Result.fail(placed.failure);

        if (post.ask === undefined && Option.isSome(standing) && standing.value.asking) {
          const itemId = standing.value.id;
          yield* replaceItem(itemId, placed.success);

          const item = yield* followUp(agent, locked.value, itemId, post, pictures);

          return Result.succeed({ item, replaced: [] });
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
        };

        return Result.succeed(yield* keepPost(agent, locked.value, write, now));
      }),
    ),
  );
}

/** The picture or the answer's file, where it is the item's: its type and where its bytes stand; nothing where the account reaches no such item or the item carries no such attachment. */
export function readInboxAttachment(
  userId: string,
  itemId: string,
  attachmentId: string,
): InboxStoreEffect<
  Option.Option<{ readonly contentType: InboxFile["contentType"]; readonly body: AttachmentBody }>
> {
  return Effect.map(
    findAttachment({ userId, itemId, attachmentId }),
    Option.map(({ contentType, ...row }) => ({ contentType, body: attachmentBodyOf(row) })),
  );
}

/** The attachment as `readInboxAttachment` reads it, served to a reader that plays the video given: a recording's MP4 copy where it plays MP4 and one is kept, and its WebM otherwise. */
export function readServedInboxAttachment(
  userId: string,
  itemId: string,
  attachmentId: string,
  playable: PlayableVideoType,
): InboxStoreEffect<
  Option.Option<{ readonly contentType: string; readonly body: AttachmentBody }>
> {
  return Effect.map(
    findServedAttachment({ userId, itemId, attachmentId, playable }),
    Option.map(({ contentType, ...row }) => ({ contentType, body: attachmentBodyOf(row) })),
  );
}

/**
 * The agent's item under the key closed with why, its revision moved on,
 * and the ask it held open withdrawn with the same why; nothing where it
 * has none under the key, or the item is not open, since an answered
 * item's ask is no longer one to withdraw. Note that the status is checked
 * in the write itself, so an answer that lands first is never closed over.
 */
export function closeInboxItem(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  key: string,
  reason: string,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const closed = yield* closeItem({ ...agent, key, reason, now });

        if (Option.isNone(closed)) return Option.none();
        const itemId = closed.value.id;
        yield* settleOpenAsks({
          itemId,
          except: null,
          status: INBOX_ASK_STATUS.WITHDRAWN,
          withdrawnReason: reason,
          withdrawnAt: now.getTime(),
        });

        return Option.some(yield* itemAsWritten(agent.userId, itemId));
      }),
    ),
  );
}

/** The agent's own item under the key, open or settled, as its tools answer with it; nothing where the agent has no thread under the key. */
export function agentInboxItemOfKey(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  key: string,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return Effect.map(
    findAgentItemOfKey({ ...agent, key }),
    Option.map((row) => storedItem(row).item),
  );
}

/**
 * The agent's own items as its tools answer with them: every one still
 * open, then the latest settled ones, few enough that a tool's answer stays
 * a small part of the agent's context. Note that the open items are read
 * apart from the bound, so one the developer has yet to answer is never
 * dropped from what the agent holds.
 */
export function agentInboxItems(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  standing?: InboxStatus,
): InboxStoreEffect<readonly InboxItem[]> {
  // Note that the agent's own read names no member, so it is handed no member's key.
  return scopeItems(
    { userId: agent.userId, scope: INBOX_SCOPE.AGENT, id: agent.agentId },
    INBOX_BOUNDS.MAX_SETTLED_TOLD,
    undefined,
    standing,
  );
}

/**
 * The task's inbox: every item still open, then the latest settled ones as
 * many as a read carries. Note that the open items are read apart from the
 * bound, because one left unanswered while many others changed must still
 * wait where the developer looks.
 */
export function taskInboxItems(
  userId: string,
  taskId: string,
): InboxStoreEffect<readonly InboxItem[]> {
  return scopeItems(
    { userId, scope: INBOX_SCOPE.TASK, id: taskId },
    INBOX_BOUNDS.MAX_ITEMS_READ,
    userId,
  );
}

/** One agent's items as any member of its workspace reads them: every open one, then the latest settled. */
export function memberAgentInboxItems(
  userId: string,
  agentId: string,
): InboxStoreEffect<readonly InboxItem[]> {
  return scopeItems(
    { userId, scope: INBOX_SCOPE.AGENT_OF_WORKSPACE, id: agentId },
    INBOX_BOUNDS.MAX_ITEMS_READ,
    userId,
  );
}

/**
 * The threads a coding agent reads beyond its own: one other agent's, or
 * one task's, of the agent's own workspace alone, as the member it acts for
 * may read them (`itemVisibleTo`), every open one and then the latest
 * settled as many as its own read is told (`MAX_SETTLED_TOLD`), each posted
 * by one of the posters named. Note that it is handed no member's key, since
 * the reader is no window that sent one.
 */
export function agentReachedInboxItems(
  reader: {
    readonly userId: string;
    readonly workspaceId: string;
    readonly posters: InboxPosters;
  },
  of: { readonly agentId: string } | { readonly taskId: string },
  standing?: InboxStatus,
): InboxStoreEffect<readonly InboxItem[]> {
  const named =
    "agentId" in of
      ? { scope: INBOX_SCOPE.AGENT_OF_WORKSPACE, id: of.agentId }
      : { scope: INBOX_SCOPE.TASK, id: of.taskId };

  return scopeItems(
    { userId: reader.userId, workspaceId: reader.workspaceId, posters: reader.posters, ...named },
    INBOX_BOUNDS.MAX_SETTLED_TOLD,
    undefined,
    standing,
  );
}

/**
 * Every item of one workspace the member may read, any member's agents' alike: every open one, then the latest
 * settled as many as an agent's own read is told (`MAX_SETTLED_TOLD`), what
 * an outside agent acting for the member reads of their inbox
 * (`member-mcp/inbox.ts`). Note that it is handed no member's key, since
 * the reader is no window that sent one.
 */
export function workspaceInboxItems(
  userId: string,
  workspaceId: string,
): InboxStoreEffect<readonly InboxItem[]> {
  return scopeItems(
    { userId, scope: INBOX_SCOPE.WORKSPACE, id: workspaceId },
    INBOX_BOUNDS.MAX_SETTLED_TOLD,
  );
}

/** Where each of the agent's items stands, the same items `memberAgentInboxItems` reads and none of their words: what a held read compares between looks. */
export function memberAgentInboxStamps(
  userId: string,
  agentId: string,
): InboxStoreEffect<readonly InboxStamp[]> {
  return scopeStamps({ userId, scope: INBOX_SCOPE.AGENT_OF_WORKSPACE, id: agentId });
}

/** Where each of the task's items stands, the same items `taskInboxItems` reads and none of their words: what a held read compares between looks. */
export function taskInboxStamps(
  userId: string,
  taskId: string,
): InboxStoreEffect<readonly InboxStamp[]> {
  return scopeStamps({ userId, scope: INBOX_SCOPE.TASK, id: taskId });
}

/** Where the scope's items stand: every open one, then the latest settled, as `scopeItems` reads them, the two at once. */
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

/** Whether the item is open, an ask not answered or a notice not acknowledged, waits on the reader, and is not its agent's turn (`AGENTS_TURN`): what a to-do count counts, and what puts the reader in the Manager chat thread an item is keyed by (`manager-threads.ts`). */
function waitingOnReader(userId: string): SQL<boolean> {
  return sql<boolean>`(${inboxItem.status} = ${INBOX_STATUS.OPEN} and ${WAITS_ON} = ${userId} and not ${AGENTS_TURN})`;
}

/**
 * Whether the item waits on the reader or was answered by them, however it
 * now stands: what keeps the reader in the Manager chat thread an ask is
 * keyed by once it is answered (`manager-threads.ts`). Note that it puts
 * the reader in the thread alone; what waits on them is `waitingOnReader`'s.
 */
export function askedOrAnsweredBy(userId: string): SQL<boolean> {
  return sql<boolean>`(${WAITS_ON} = ${userId} or ${inboxItem.answeredBy} = ${userId})`;
}

/** The item, with the key its answer was taken under; nothing for one of a workspace the account is not in. */
export function readInboxItem(
  userId: string,
  itemId: string,
): InboxStoreEffect<Option.Option<StoredInboxItem>> {
  return Effect.map(
    findItem({ userId, itemId }),
    Option.map((row) => storedItem(row, userId)),
  );
}

/**
 * The messages one page of a thread's read takes: the latest written before
 * the message `before` names, or before none, as many as a read carries and
 * one more, which tells that an earlier page stands; none where `before`
 * names a message of another thread. Note that the cursor is read under its
 * own name, because the page's rows go by the table's name.
 */
function pageMessages(before: string | null): SQL {
  const cursor = sql.identifier("cursor");
  const column = (name: string) => sql`${cursor}.${sql.identifier(name)}`;

  const older =
    before === null
      ? sql``
      : sql` and (${inboxMessage.createdAt}, ${inboxMessage.id}) < (select ${column(inboxMessage.createdAt.name)}, ${column(inboxMessage.id.name)} from ${inboxMessage} as ${cursor} where ${column(inboxMessage.id.name)} = ${before} and ${column(inboxMessage.itemId.name)} = ${ITEM_ID})`;

  return messagesAs(
    sql`select * from ${inboxMessage} where ${inboxMessage.itemId} = ${ITEM_ID}${older} order by ${inboxMessage.createdAt} desc, ${inboxMessage.id} desc limit ${sql.raw(String(INBOX_BOUNDS.MAX_MESSAGES_READ + 1))}`,
  );
}

const ThreadPageRowSchema = Schema.Struct({
  status: Schema.Literals(Object.values(INBOX_STATUS)),
  openAskMessageId: Schema.NullOr(Schema.String),
  closedReason: Schema.NullOr(Schema.String),
  messages: Schema.Array(MessageRowSchema),
});

/** One page of the item's messages, with where its asks stand, where the account may read the item. */
const findThreadPage = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    itemId: Schema.String,
    before: Schema.NullOr(Schema.String),
  }),
  Result: ThreadPageRowSchema,
  execute: ({ userId, itemId, before }) =>
    Database.use((db) =>
      db
        .select({
          status: inboxItem.status,
          openAskMessageId: inboxItem.openAskMessageId,
          closedReason: inboxItem.closedReason,
          messages: messagesOf(pageMessages(before)),
        })
        .from(inboxItem)
        .where(and(eq(inboxItem.id, itemId), itemVisibleTo(userId))),
    ),
});

/** One page of a thread's messages, oldest first, and whether an earlier page stands before it. */
export interface InboxThreadPage {
  readonly messages: readonly InboxMessage[];
  readonly older: boolean;
}

/**
 * One page of a thread's messages as the account may read them, oldest
 * first, each ask as it stands on the item: the latest as many as a read
 * carries, written before the message `before` names, or the thread's
 * latest where it names none; nothing for an item the account may not read.
 * Note that it is handed no member's key, since the reader is no window
 * that sent one.
 */
export function inboxThreadPage(
  userId: string,
  itemId: string,
  before: string | undefined,
): InboxStoreEffect<Option.Option<InboxThreadPage>> {
  return Effect.map(
    findThreadPage({ userId, itemId, before: before ?? null }),
    Option.map((row) => {
      const older = row.messages.length > INBOX_BOUNDS.MAX_MESSAGES_READ;
      const kept = older ? row.messages.slice(1) : row.messages;

      return { messages: kept.map((each) => storedMessage(each, row, undefined)), older };
    }),
  );
}

/** Where the item stands, its agent, task, and workspace, as a link by its id alone is opened; nothing for one the account may not read, as for one that does not exist. */
export function readInboxItemHome(
  userId: string,
  itemId: string,
): InboxStoreEffect<Option.Option<InboxItemHome>> {
  return findItemHome({ userId, itemId });
}

/**
 * What the marker's write came to: the transaction that moved the marker,
 * none where the account reaches an item whose marker stood as asked
 * already, and false where it reaches no such item.
 */
function markerFound(
  marked: Option.Option<typeof MarkedSchema.Type>,
  request: typeof ReaderItemSchema.Type,
): InboxStoreEffect<InboxMarked | false> {
  if (Option.isSome(marked)) return Effect.succeed({ txid: marked.value.txid });

  return Effect.map(findReachedItem(request), (found) => (Option.isSome(found) ? {} : false));
}

/**
 * The item marked read for the member, read through its last change and
 * no longer marked unread, which is what opening it does: the transaction
 * that wrote it, or false where the account reaches no such item. A read
 * already standing writes nothing and answers no transaction, so marking an
 * item read again is one statement and one lookup.
 */
export function markInboxItemRead(
  userId: string,
  itemId: string,
): InboxStoreEffect<InboxMarked | false> {
  const request = { userId, itemId };

  return Effect.flatMap(upsertRead(request), (marked) => markerFound(marked, request));
}

/** The item marked unread for the member, standing so until they read it again, whatever changes meanwhile; the transaction as marking it read answers it. */
export function markInboxItemUnread(
  userId: string,
  itemId: string,
): InboxStoreEffect<InboxMarked | false> {
  const request = { userId, itemId };

  return Effect.flatMap(upsertUnread(request), (marked) => markerFound(marked, request));
}

/**
 * The item's reminder set for the member for `until`, on the message of
 * its thread `messageId` names or on the item as a whole where none is
 * named, or canceled where `until` is null, leaving whether it is read
 * alone; the transaction that wrote it and whether the item is unread for
 * them, or false where the account reaches no such item, or its thread
 * holds no such message. The member's one reminder on the item moves to
 * wherever it is set last. A cancel naming `dueAt` cancels the reminder
 * that came due then alone, leaving one set again since. Another member's
 * marker is never touched.
 */
export function remindInboxItem(
  userId: string,
  itemId: string,
  until: Date | null,
  messageId: string | null = null,
  dueAt?: Date,
): InboxStoreEffect<(InboxMarked & { readonly unread: boolean }) | false> {
  const request = { userId, itemId };

  return Effect.gen(function* () {
    // Note that a reminder canceled stands on no message, whichever one the caller named.
    const on = until === null ? null : messageId;

    const written = yield* upsertReminder({
      ...request,
      until,
      messageId: on,
      dueAt: until === null ? (dueAt ?? null) : null,
    });

    // Note that a message of no thread of the item writes nothing, which reads as no such item rather than a reminder already standing.
    if (Option.isNone(written) && on !== null) return false;
    const marked = yield* markerFound(written, request);

    if (marked === false) return false;
    const read = yield* findReaderUnread(request);

    return { ...marked, unread: Option.isSome(read) && read.value.unread };
  });
}

/**
 * Every item the member's Inbox lists marked read for them, open or
 * settled, in the one workspace named or in every workspace of theirs
 * where none is: how many were unread, an item back from a reminder counted
 * among them, and the transaction that marked them, none where none was. An
 * item already read is not written, and another member's markers are never
 * touched.
 */
export function markInboxRead(
  userId: string,
  workspaceId: string | undefined,
): InboxStoreEffect<InboxMarked & { readonly marked: number }> {
  return Effect.map(upsertAllRead({ userId, workspaceId: workspaceId ?? null }), (marked) => {
    const [first] = marked;

    return first === undefined ? { marked: 0 } : { marked: marked.length, txid: first.txid };
  });
}

/**
 * The ask of the message named open again on the item that had held it,
 * where its moves allow it; otherwise the item holds no ask open, so it
 * never points at an ask that does not stand open.
 */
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

/**
 * The answer taken back off the item it was taken on under the key,
 * opening it again and holding open again the ask the answer settled, where
 * one did; its id, or nothing where that answer no longer stands.
 */
const withdrawAnswer = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    itemId: Schema.String,
    answerKey: Schema.String,
    openAsk: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, itemId, answerKey, openAsk, now }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({
          status: INBOX_STATUS.OPEN,
          answerKey: null,
          answeredBy: null,
          settledAt: null,
          updatedAt: now,
          openAskMessageId: openAsk,
        })
        .where(
          and(
            eq(inboxItem.id, itemId),
            itemVisibleTo(userId),
            eq(inboxItem.answerKey, answerKey),
            itemMovesTo(INBOX_STATUS.OPEN, [INBOX_STATUS.ANSWERED]),
          ),
        )
        .returning({ id: inboxItem.id }),
    ),
});

/**
 * The answer taken under the key withdrawn, where it still stands: the item
 * open again, and the member's message that carried it deleted with its
 * files and the ask it answered open again, or, for a nod on a notice, the
 * notice waiting on the nod again; nothing where it does not stand.
 */
export function withdrawInboxAnswer(
  userId: string,
  itemId: string,
  answerKey: string,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const answering = yield* findAnsweringMessage({ itemId, clientKey: answerKey });
        const openAsk = Option.isSome(answering) ? answering.value.answers.ask : null;
        const withdrawn = yield* withdrawAnswer({ userId, itemId, answerKey, openAsk, now });

        if (Option.isNone(withdrawn)) return Option.none();

        if (openAsk !== null) {
          yield* reopenAskOrNone(itemId, openAsk);
          yield* deleteMessage({ itemId, clientKey: answerKey });
        }

        // The answer taken back is the member's own, so it leaves the item read for them as the answer did.
        yield* upsertRead({ userId, itemId });

        return Option.map(
          yield* findItem({ userId, itemId }),
          (row) => storedItem(row, userId).item,
        );
      }),
    ),
  );
}

/**
 * The item closed by a member without an answer, at the revision named and
 * under the key their client sent the close with, where it is open there,
 * and the ask it held open withdrawn with no reason and naming the member,
 * which is how a member's close reads on the thread; nothing where it is not open there,
 * or where a message of the thread holds the key.
 * The revision stays, as an answer's does. The close is the member's own,
 * so it leaves the item read for them, as an answer does; a message is
 * written for it only where it carries a note, words or files, which is
 * written as the member's under the close's key in the same write. Answers
 * the transaction it was written in beside the item.
 */
export function closeInboxItemAsMember(
  userId: string,
  itemId: string,
  revision: number,
  closeKey: string,
  note: { readonly text: string; readonly files: readonly AgentAttachment[] } = {
    text: "",
    files: [],
  },
): InboxFileWriteEffect<Option.Option<InboxItemWritten>> {
  return withAttachmentUploads(
    Effect.flatMap(memberFilesOf(note.files), (files) =>
      closeAsMember(userId, itemId, revision, closeKey, { text: note.text, files }),
    ),
  );
}

/** A member's close written, as `closeInboxItemAsMember` writes one, its note's files already in the Blob store. */
function closeAsMember(
  userId: string,
  itemId: string,
  revision: number,
  closeKey: string,
  note: { readonly text: string; readonly files: readonly MessageFile[] },
): InboxStoreEffect<Option.Option<InboxItemWritten>> {
  const noted = note.text !== "" || note.files.length > 0;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;

        // A key a message of the thread holds names that message, never this close, so taking the close back deletes only its own note.
        if (yield* keyTaken(itemId, closeKey)) return Option.none();
        const closed = yield* memberCloseItem({ userId, itemId, revision, closeKey, now });

        if (Option.isNone(closed)) return Option.none();

        if (noted) {
          yield* keepMemberMessage({
            userId,
            itemId,
            clientKey: closeKey,
            words: note.text,
            files: note.files,
            answers: null,
            now,
          });
        }

        // Note that the reason is left out, because an agent's close always says why and a member's never does, and the closer is kept on the ask, since the item forgets them once a post opens it again.
        yield* settleOpenAsks({
          itemId,
          except: null,
          status: INBOX_ASK_STATUS.WITHDRAWN,
          withdrawnReason: null,
          withdrawnAt: now.getTime(),
          withdrawnBy: userId,
        });
        yield* upsertRead({ userId, itemId });
        const { txid } = closed.value;

        return Option.map(yield* findItem({ userId, itemId }), (row) => ({
          ...storedItem(row, userId).item,
          txid,
        }));
      }),
    ),
  );
}

/**
 * A member's close taken back off the item it was taken on under the key,
 * opening it again and holding open again the ask it withdrew, where it
 * withdrew one; its id, or nothing where that close no longer stands.
 */
const withdrawClose = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    itemId: Schema.String,
    closeKey: Schema.String,
    openAsk: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, itemId, closeKey, openAsk, now }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({
          status: INBOX_STATUS.OPEN,
          answerKey: null,
          closedBy: null,
          settledAt: null,
          updatedAt: now,
          openAskMessageId: openAsk,
        })
        .where(
          and(
            eq(inboxItem.id, itemId),
            itemVisibleTo(userId),
            eq(inboxItem.answerKey, closeKey),
            itemMovesTo(INBOX_STATUS.OPEN, [INBOX_STATUS.CLOSED]),
            // The agent's own close since, which always says why, is never opened by taking the member's back.
            isNull(inboxItem.closedReason),
          ),
        )
        .returning({ id: inboxItem.id }),
    ),
});

/** The item's latest message that asks, with its ask as it was kept. */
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

/**
 * The ask a member's close withdrew, by its message: the item's latest ask,
 * where it stands withdrawn with no reason. Note that no post can have
 * come since the close, because a post clears the key the close stands
 * under, so the latest ask is the one it withdrew.
 */
function askTheCloseWithdrew(itemId: string): InboxStoreEffect<string | null> {
  return Effect.map(findLatestAsk({ itemId }), (latest) =>
    Option.isSome(latest) &&
    latest.value.ask.status === INBOX_ASK_STATUS.WITHDRAWN &&
    latest.value.ask.withdrawnReason === undefined
      ? latest.value.id
      : null,
  );
}

/** The member's close taken under the key withdrawn, the item open again, the ask it withdrew open again, and the note written beside it taken back off the thread, where it still stands; nothing where it does not. */
export function withdrawInboxClose(
  userId: string,
  itemId: string,
  closeKey: string,
): InboxStoreEffect<Option.Option<InboxItem>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const openAsk = yield* askTheCloseWithdrew(itemId);
        const withdrawn = yield* withdrawClose({ userId, itemId, closeKey, openAsk, now });

        if (Option.isNone(withdrawn)) return Option.none();
        yield* deleteMessage({ itemId, clientKey: closeKey });

        if (openAsk !== null) yield* reopenAskOrNone(itemId, openAsk);
        yield* upsertRead({ userId, itemId });

        return Option.map(
          yield* findItem({ userId, itemId }),
          (row) => storedItem(row, userId).item,
        );
      }),
    ),
  );
}

/** A file's base64 as the bytes it spells; the wire held it to standard padded base64 already. */
function bytesOf(file: AgentAttachment): Uint8Array {
  return new Uint8Array(Buffer.from(file.data, "base64"));
}

/** The answer's own words, its files, and the ask it settles, by message, as the answer's write keeps them. */
interface AnswerWrite {
  readonly userId: string;
  readonly itemId: string;
  readonly answerKey: string;
  readonly words: string;
  readonly files: readonly MessageFile[];
  /** The message whose ask the answer settles. */
  readonly askId: string;
  /** The answer to the ask as a member's message carries it. */
  readonly answers: InboxAnswers;
  readonly now: Date;
}

/**
 * The member's message that carries an answer or a close's note, written
 * under its key; the caller found no message under it first, so one
 * standing there now is a race that rolls the write back rather than
 * leaving it unheard.
 */
function answeringMessage(
  message: typeof MessageWriteSchema.Type,
): InboxStoreEffect<Option.Some<{ readonly id: string }>> {
  return insertMessage(message).pipe(
    Effect.flatMap((written) =>
      Option.isSome(written)
        ? Effect.succeed(written)
        : Effect.die(new Error("a message took the key while it was written")),
    ),
  );
}

/**
 * The member's message written under the key with its words, its files,
 * and the answer it carries, where it carries one: what an answer taken and
 * a close with a note write on the thread (`answeringMessage`).
 */
function keepMemberMessage(write: {
  readonly userId: string;
  readonly itemId: string;
  readonly clientKey: string;
  readonly words: string;
  readonly files: readonly MessageFile[];
  readonly answers: InboxAnswers | null;
  readonly now: Date;
}): InboxStoreEffect<void> {
  return Effect.gen(function* () {
    const { itemId, now } = write;

    const written = yield* answeringMessage({
      itemId,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      userId: write.userId,
      text: write.words,
      ask: null,
      answers: write.answers,
      addresseeId: null,
      clientKey: write.clientKey,
      now,
    });

    if (write.files.length === 0) return;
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
  });
}

/**
 * What an answer taken writes beside the item: the ask it settles stood
 * answered, and the member's message carrying the answer, under the
 * answer's key, with the answer's words and its files.
 */
function keepAnswer(write: AnswerWrite): InboxStoreEffect<void> {
  return Effect.andThen(
    standAsk({
      messageId: write.askId,
      status: INBOX_ASK_STATUS.ANSWERED,
      withdrawnReason: null,
      withdrawnAt: null,
    }),
    keepMemberMessage({ ...write, clientKey: write.answerKey }),
  );
}

/** Whether a message of the item's thread stands under the key. */
function keyTaken(itemId: string, clientKey: string): InboxStoreEffect<boolean> {
  return Effect.map(findKeyedMessage({ itemId, clientKey }), Option.isSome);
}

/**
 * A member's nod on a notice, Got it, taken at the revision they were
 * shown under the key their client sent it with: the notice answered,
 * which its agent never hears unless it waits on it, and left read for the
 * member. Nothing where the item is no open notice at that revision, or a
 * message of its thread holds the key. Answers the transaction it was
 * written in beside the item.
 */
export function acknowledgeInboxItem(
  userId: string,
  itemId: string,
  revision: number,
  answerKey: string,
): InboxStoreEffect<Option.Option<InboxItemWritten>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;

        // A key a message of the thread holds names that message, never this nod.
        if (yield* keyTaken(itemId, answerKey)) return Option.none();
        const nodded = yield* acknowledgeNotice({ userId, itemId, revision, answerKey, now });

        if (Option.isNone(nodded)) return Option.none();
        // The member's own nod leaves the item read for them.
        yield* upsertRead({ userId, itemId });
        const { txid } = nodded.value;

        return Option.map(yield* findItem({ userId, itemId }), (row) => ({
          ...storedItem(row, userId).item,
          txid,
        }));
      }),
    ),
  );
}

/** What an answer to an ask came to. */
export const INBOX_ASK_ANSWER = {
  /** This write took it. */
  TAKEN: "taken",
  /** An answer under the same key stands on the item already. */
  REPEATED: "repeated",
  /** The ask is no longer the item's open one: answered, replaced, or withdrawn. */
  NOT_OPEN: "not-open",
  /** The answer does not fit the ask; nothing was written. */
  REFUSED: "refused",
} as const;

type InboxAskAnswer = (typeof INBOX_ASK_ANSWER)[keyof typeof INBOX_ASK_ANSWER];

/** Why an answer under a key the thread already holds is refused: the key names another message, or the same key with other words, files, or answer. */
const KEY_NAMES_ANOTHER_MESSAGE = "The key names another message of the thread.";

/** What an answer to an ask came to: the item as it then stands, what this write did, and why it was refused, where it was. */
interface InboxAskAnswered {
  readonly item: InboxItem;
  readonly outcome: InboxAskAnswer;
  readonly refusal?: string;
  /** The ask this write answered, where it took the answer, which the item's thread read may no longer carry. */
  readonly ask?: InboxAsk;
  /** The transaction this write took the answer in; none where it took none. */
  readonly txid?: string;
}

/**
 * A member's answer to the ask the item holds open, named by its message:
 * checked against the ask
 * (`inboxAnswersRefusal`), then written in one write as the member's
 * message carrying it under the client's key, with its words and files,
 * the ask stood answered, and the item answered; nothing where the account reaches no such
 * item. The same answer sent again under the key it was taken by, by the
 * same member with the same words and files, finds it taken; any other
 * under a key the thread already holds is refused, so the agent never hears
 * what the thread does not show. An ask the item no longer holds open
 * takes none.
 */
export function answerInboxAsk(
  userId: string,
  itemId: string,
  sent: {
    readonly answers: InboxAnswers;
    readonly text: string;
    readonly clientKey: string;
    readonly files?: readonly AgentAttachment[] | undefined;
  },
): InboxFileWriteEffect<Option.Option<InboxAskAnswered>> {
  return withAttachmentUploads(
    Effect.flatMap(memberFilesOf(sent.files ?? []), (files) =>
      answerAsk(userId, itemId, sent, files),
    ),
  );
}

/** A member's answer written, as `answerInboxAsk` writes one, its files already in the Blob store. */
function answerAsk(
  userId: string,
  itemId: string,
  sent: {
    readonly answers: InboxAnswers;
    readonly text: string;
    readonly clientKey: string;
    readonly files?: readonly AgentAttachment[] | undefined;
  },
  files: readonly MessageFile[],
): InboxStoreEffect<Option.Option<InboxAskAnswered>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const found = yield* findItem({ userId, itemId });

        if (Option.isNone(found)) return Option.none();

        const standing = (outcome: InboxAskAnswer, refusal?: string) =>
          Option.some({
            item: storedItem(found.value, userId).item,
            outcome,
            ...(refusal === undefined ? undefined : { refusal }),
          });

        const keyed = yield* findKeyedMessage({ itemId, clientKey: sent.clientKey });

        if (Option.isSome(keyed)) {
          // Only the same answer sent again is the one taken, so the agent never hears what the thread does not hold.
          const resent =
            found.value.answerKey === sent.clientKey &&
            sameAnswers(keyed.value.answers, sent.answers) &&
            sameMessage(keyed.value, {
              userId,
              text: sent.text,
              files,
            });

          return resent
            ? standing(INBOX_ASK_ANSWER.REPEATED)
            : standing(INBOX_ASK_ANSWER.REFUSED, KEY_NAMES_ANOTHER_MESSAGE);
        }

        if (found.value.answerKey === sent.clientKey) {
          return standing(INBOX_ASK_ANSWER.REFUSED, KEY_NAMES_ANOTHER_MESSAGE);
        }

        const asking = yield* findOpenAsk({ userId, itemId });

        if (Option.isNone(asking) || asking.value.id !== sent.answers.ask) {
          return standing(INBOX_ASK_ANSWER.NOT_OPEN);
        }

        const ask = knownAsk(asking.value.ask);

        const refusal =
          ask === undefined
            ? "The ask is one this version does not know."
            : inboxAnswersRefusal(ask, sent.answers, sent.text, sent.files ?? []);

        if (refusal !== undefined) return standing(INBOX_ASK_ANSWER.REFUSED, refusal);
        const now = yield* DateTime.nowAsDate;

        const answered = yield* answerItem({
          userId,
          itemId,
          revision: found.value.revision,
          askId: asking.value.id,
          answerKey: sent.clientKey,
          now,
        });

        if (Option.isNone(answered)) return standing(INBOX_ASK_ANSWER.NOT_OPEN);
        // The member's own answer leaves the item read for them, and unread for every other member.
        yield* upsertRead({ userId, itemId });
        yield* keepAnswer({
          userId,
          itemId,
          answerKey: sent.clientKey,
          words: sent.text,
          files,
          askId: asking.value.id,
          answers: sent.answers,
          now,
        });
        const item = yield* itemAsWritten(userId, itemId, userId);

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

/** Who writes a message on an item's thread: a member of its workspace by their account, under the key their client made, or the item's own agent. */
type InboxMessageWriter =
  | {
      readonly author: typeof INBOX_MESSAGE_AUTHOR.MEMBER;
      readonly userId: string;
      readonly clientKey: string;
      /** The revision of the notice the member was shown, which their message settles; absent where it settles none. */
      readonly revision?: number | undefined;
    }
  | {
      readonly author: typeof INBOX_MESSAGE_AUTHOR.AGENT;
      /** The member the agent's words were addressed to; null where it named none. */
      readonly addresseeId: string | null;
    };

/** What a member's message under its key came to. */
export const INBOX_MESSAGE_OUTCOME = {
  /** This write wrote it. */
  WRITTEN: "written",
  /** The key found the same message written already, by the same member, with the same words and files. */
  REPEATED: "repeated",
  /** The key found another message written already, by another member or with other words or files; nothing was written. */
  KEY_REUSED: "key-reused",
} as const;

type InboxMessageOutcome = (typeof INBOX_MESSAGE_OUTCOME)[keyof typeof INBOX_MESSAGE_OUTCOME];

/** What a message came to: the item as it then stands, what this write did, and the transaction it wrote the message in; none where it wrote nothing. */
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

/** The message standing under a member's key on the item: who wrote it, its words, its files by name and type in order, and the answer it carries. */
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

/** Whether two lists hold the same entries in the same order, by the test given; an absent list holds none. */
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

/** Whether the answer standing on a message is the one sent again: the same ask, reply, picks, values, and ticks, in order. */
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

/** Whether the message standing under the key is the one sent again: the same member, the same words, and the same files by name and type. */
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

/**
 * The rest of a message's write once its row stands: its files in the order
 * given, the item's last change moved to now, and, for a member's, the item
 * read for them and the notice they were shown settled. It answers the
 * transaction it wrote in, which the item's touch names.
 */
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
      // A member's own message leaves the item read for them, and unread for every other member.
      yield* upsertRead({ userId: member.userId, itemId });
      // Their words on the notice they were shown are their nod to it, as Got it is.
      const { userId, clientKey: answerKey, revision } = member;

      if (revision !== undefined) {
        yield* acknowledgeNotice({ userId, itemId, revision, answerKey, now });
      }
    }

    return Option.getOrUndefined(touched)?.txid;
  });
}

/**
 * The message written on the item's thread, the item standing open or
 * settled, with the files it carried in the order given, and the item's
 * last change moved to now, all in one write: the item's status, answer,
 * and revision are left as they stand, but that a member's message naming
 * the revision of the notice it answers settles it as their nod does. A member's message sent again under
 * its key is the one already written, which writes nothing and moves
 * nothing; another message under a key already taken, by another member or
 * with other words or files, is refused as the key reused, so the thread
 * never names one message while the agent hears another. A member's
 * message marks the item read for them in the same write. The item comes
 * back as the reader named reads it: the member, or the agent's starter,
 * with the transaction the message was written in, which a window following
 * the item's reads waits for before it lets go of the message it drew.
 * The caller has read the item as the writer may reach it, so the
 * item named is one that stands.
 */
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
          itemId,
          author: writer.author,
          userId: member?.userId ?? null,
          text,
          ask: null,
          answers: null,
          addresseeId: writer.author === INBOX_MESSAGE_AUTHOR.AGENT ? writer.addresseeId : null,
          clientKey: member?.clientKey ?? null,
          now,
        });

        // Note that the transaction's id is named only where the message was written, since a repeat wrote nothing to wait for.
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

/** What a member's message whose key found one standing came to: the same message sent again, or another under a key reused. */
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

/**
 * A member's message on an item of a workspace they are a member of, open
 * or settled, as `writeInboxMessage` writes one; nothing where the account
 * reaches no such item.
 */
export function postInboxMessage(
  userId: string,
  itemId: string,
  message: {
    readonly text: string;
    readonly clientKey: string;
    readonly files?: readonly AgentAttachment[] | undefined;
    /** The revision of the notice the member was shown, which the message settles where it still stands there. */
    readonly revision?: number | undefined;
  },
): InboxFileWriteEffect<Option.Option<InboxMessageWritten>> {
  const { clientKey, revision } = message;

  return withAttachmentUploads(
    Effect.gen(function* () {
      const found = yield* findItem({ userId, itemId });

      if (Option.isNone(found)) return Option.none();
      const files = yield* memberFilesOf(message.files ?? []);

      return yield* writeInboxMessage(
        userId,
        itemId,
        { author: INBOX_MESSAGE_AUTHOR.MEMBER, userId, clientKey, revision },
        message.text,
        files,
      );
    }),
  );
}

/** The longest stem a key minted from a subject keeps, leaving room for the number that sets it apart from one the agent keeps already. */
const KEY_STEM_CHARS = INBOX_BOUNDS.MAX_KEY_CHARS - 8;

/** The stem of a key minted from a subject that spells no letter or digit. */
const KEY_STEM_FALLBACK = "thread";

/** A subject as the stem of a key, spelled as an agent spells one: its letters and digits in lower case, each run of anything else one hyphen. */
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

/** The stem, or the stem numbered from two, whichever first names no item of the agent's. */
function freeKey(stem: string, taken: ReadonlySet<string>): string {
  if (!taken.has(stem)) return stem;
  let next = 2;

  while (taken.has(`${stem}-${next}`)) next += 1;

  return `${stem}-${next}`;
}

/** The agent's keys that are the stem or the stem numbered, which a key minted from it must not be. Note that a stem spells no `%` or `_`, so it matches as written. */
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

/** The agent, where the member may read it (`agentVisibleTo`), as an item of its reaches them (`itemVisibleTo`). */
const findReachedAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), agentVisibleTo(userId))),
    ),
});

/** The thread the member started with the agent under the key their client sent it with: the item whose first message is theirs under it. */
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

/**
 * A thread a member opens, written under the agent's starter as every item
 * of the agent's is, so its tools find it under the key: settled with the
 * member's own nod, since it asks the member nothing and waits on the
 * agent, its words being its first message.
 */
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
          status: INBOX_STATUS.ANSWERED,
          answerKey: clientKey,
          answeredBy: memberId,
          postedAt: now,
          settledAt: now,
          updatedAt: now,
        })
        .returning({ id: inboxItem.id }),
    ),
});

/** A thread a member started, deleted with its messages and files, where it still holds nothing but their first message under the key. */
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

/**
 * A thread a member opens with an agent of a workspace they are a member of
 * and whose agent they see, as a new mail is written: an item under a key
 * minted from its subject, past every key the agent keeps, so it never
 * writes over one of the agent's, and the member's words and files as its
 * first message, read for them. The agent's row is locked as its own posts
 * lock it, so a post of its own under the minted key waits on this one. A
 * thread started again under the client's key is the one it started, which
 * writes nothing; nothing where the member does not reach the agent, or its
 * starter is no longer a member of its workspace; one started again with
 * other words or files is refused as the key reused. The item comes back
 * as the member reads it.
 */
export function startInboxThread(
  userId: string,
  agent: InboxAgent,
  thread: {
    readonly title: string;
    readonly text: string;
    readonly clientKey: string;
    readonly files?: readonly AgentAttachment[] | undefined;
  },
): InboxFileWriteEffect<Option.Option<InboxMessageWritten>> {
  return withAttachmentUploads(
    Effect.flatMap(memberFilesOf(thread.files ?? []), (files) =>
      startThread(userId, agent, thread, files),
    ),
  );
}

/** A member's thread started, as `startInboxThread` starts one, its files already in the Blob store. */
function startThread(
  userId: string,
  agent: InboxAgent,
  thread: { readonly title: string; readonly text: string; readonly clientKey: string },
  files: readonly MessageFile[],
): InboxStoreEffect<Option.Option<InboxMessageWritten>> {
  const { title, text, clientKey } = thread;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const reached = yield* findReachedAgent({ userId, agentId: agent.agentId });

        if (Option.isNone(reached)) return Option.none();
        const locked = yield* lockAgent(agent);

        if (Option.isNone(locked)) return Option.none();

        const started = yield* findStartedThread({ userId, agentId: agent.agentId, clientKey });

        if (Option.isSome(started)) {
          const item = yield* itemAsWritten(userId, started.value.id, userId);
          const first = yield* findKeyedMessage({ itemId: item.id, clientKey });
          // Note that other words or files under a key taken are refused, so the agent never hears what the thread does not show; the subject is not compared, since the agent may retitle the thread and the agent hears it as the thread stands.
          const same = Option.isSome(first) && sameMessage(first.value, { userId, text, files });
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
          memberId: userId,
          clientKey,
          now,
        }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

        const message = yield* writtenMessage({
          itemId,
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          userId,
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
        yield* upsertRead({ userId, itemId });
        const item = yield* itemAsWritten(userId, itemId, userId);

        return Option.some({ item, outcome: INBOX_MESSAGE_OUTCOME.WRITTEN });
      }),
    ),
  );
}

/**
 * A thread a member started with no subject given the title named, where
 * it still bears the one its first message stood for, so a title its agent
 * wrote since stands; its revision moved on, which wakes every held read of
 * it, and its last change left as it was, so it neither moves in the list
 * nor reads unread to the member who sent it.
 */
const retitleItem = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, standing: Schema.String, title: Schema.String }),
  execute: ({ itemId, standing, title }) =>
    Database.use((db) =>
      db
        .update(inboxItem)
        .set({ title, revision: sql`${inboxItem.revision} + 1` })
        .where(and(eq(inboxItem.id, itemId), eq(inboxItem.title, standing))),
    ),
});

/** A thread started with no subject titled anew, where it still bears the title it was started under (`retitleItem`). */
export function retitleInboxThread(
  itemId: string,
  standing: string,
  title: string,
): InboxStoreEffect<void> {
  return title === standing ? Effect.void : retitleItem({ itemId, standing, title });
}

/**
 * A thread the member started taken back, as a message the agent was not
 * told is: deleted whole, where the member reaches it and it holds nothing
 * but their first message under the key, so a thread the agent has since
 * written on stands.
 */
export function withdrawInboxThread(
  userId: string,
  itemId: string,
  clientKey: string,
): InboxStoreEffect<void> {
  return Effect.flatMap(findItem({ userId, itemId }), (found) =>
    Option.isNone(found) ? Effect.void : deleteStartedItem({ itemId, clientKey }),
  );
}

/** The agent's own item under the key, as its tools name one, and whether it holds an ask open, where the member who started the agent is still a member of the item's workspace. */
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

/**
 * The agent's message on the thread of its own item under the key, open or
 * settled, as `writeInboxMessage` writes one, with the pictures it read from
 * its sandbox, each named by its file's own name; nothing where it has no
 * item under the key, or its starter has left the item's workspace, which
 * writes there as one outside it no longer.
 */
export function replyInboxItem(
  agent: Pick<InboxAgent, "userId" | "agentId">,
  key: string,
  text: string,
  pictures: readonly InboxNamedImage[] = [],
): InboxFileWriteEffect<Option.Option<InboxItem>> {
  return withAttachmentUploads(
    Effect.gen(function* () {
      const found = yield* findAgentItem({ ...agent, key });

      if (Option.isNone(found)) return Option.none();
      const files = yield* Effect.forEach(pictures, messageFileOf);

      const written = yield* writeInboxMessage(
        agent.userId,
        found.value.id,
        { author: INBOX_MESSAGE_AUTHOR.AGENT, addresseeId: null },
        text,
        files,
      );

      return Option.map(written, (each) => each.item);
    }),
  );
}

/**
 * The member's message written under the key taken back off the item's
 * thread, its files with it, where the account still reaches the item: what
 * a hand-off to the agent that failed leaves, so the thread never shows a
 * message the agent was not told. The item's last change stays where the
 * message moved it, and a notice the message settled waits on the
 * developer's nod again.
 */
export function withdrawInboxMessage(
  userId: string,
  itemId: string,
  clientKey: string,
): InboxStoreEffect<void> {
  const withdrawn = Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    yield* withdrawAnswer({ userId, itemId, answerKey: clientKey, openAsk: null, now });
    yield* deleteMessage({ itemId, clientKey });
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    Effect.flatMap(findItem({ userId, itemId }), (found) =>
      Option.isNone(found) ? Effect.void : client.withTransaction(withdrawn),
    ),
  );
}

/** One item that waits as the account's read holds it: the entry the wire carries, and where it stands, which a cursor digests. */
type AccountWaitingRow = AccountInboxEntry & Pick<InboxStamp, "status">;

/**
 * Every item that waits on the developer across the account's tasks, the
 * latest changed first: open.
 * Note that none is left out for being old, because one left unanswered
 * while many others changed must still be counted; the open bound per
 * agent keeps these few.
 */
export function accountWaitingItems(
  userId: string,
): InboxStoreEffect<readonly AccountWaitingRow[]> {
  return Effect.map(findWaitingItems({ userId }), (rows) =>
    rows.map(({ taskId, ...row }) => ({
      ...row,
      // Note that the reminder is carried under `snoozedUntil` too, as `liveReminderFor` carries it.
      snoozedUntil: row.remindAt,
      taskId: taskId,
      postedAt: row.postedAt.getTime(),
      updatedAt: row.updatedAt.getTime(),
    })),
  );
}

/** Where each item `accountWaitingItems` reads stands, the same items and none of their words: what a held read of the account compares between looks. */
export function accountWaitingStamps(userId: string): InboxStoreEffect<readonly InboxStamp[]> {
  return Effect.map(findWaitingStamps({ userId }), (rows) =>
    rows.map((row) => ({ ...row, updatedAt: row.updatedAt.getTime() })),
  );
}

/** How many open items the reader may read wait on them with no reminder set for later than `now`, in epoch milliseconds. */
const countWaitingDue = SqlSchema.findOne({
  Request: Schema.Struct({ userId: Schema.String, now: Schema.Number }),
  Result: Schema.Struct({ waiting: Schema.Number }),
  execute: ({ userId, now }) =>
    Database.use((db) =>
      db
        .select({ waiting: sql<number>`count(*)::int` })
        .from(inboxItem)
        .where(
          and(
            itemVisibleTo(userId),
            waitingOnReader(userId),
            sql`coalesce(${remindAtMillisFor(userId)} <= ${now}, true)`,
          ),
        ),
    ),
});

/**
 * How many items wait on the reader now, as the desktop's Dock badge counts
 * them (`@repo/host/agent-notices`): every open item, a question and a
 * notice not yet acknowledged alike, that waits on them (`WAITS_ON`), but
 * those whose reminder is set for later than `now`; what a push to their
 * phone sets its badge to.
 */
export function inboxWaitingCount(userId: string, now: number): InboxStoreEffect<number> {
  return countWaitingDue({ userId, now }).pipe(
    // A count that returned no row is the database breaking its own contract, not an outcome.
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

/** The member the item waits on (`WAITS_ON`), by account; nothing for an item that is gone. */
export function inboxItemWaitsOn(itemId: string): InboxStoreEffect<Option.Option<string>> {
  return Effect.map(
    findItemWaitsOn(itemId),
    Option.map((row) => row.waitsOn),
  );
}

/**
 * Every task of the account's that holds an inbox item, waiting or settled,
 * with how many, how many are the reader's to do, and when the latest
 * changed, the task whose item changed latest first: what the desktop's
 * Inbox lists.
 */
export function accountInboxTasks(userId: string): InboxStoreEffect<readonly AccountInboxTask[]> {
  return Effect.map(findTasksWithItems({ userId }), (rows) =>
    rows.map(({ taskId, ...row }) => ({
      ...row,
      taskId: taskId,
      updatedAt: row.updatedAt.getTime(),
    })),
  );
}
