import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachmentType,
} from "@repo/features/agent-wire";
import { AUDIO_TYPE } from "@repo/features/audio-signature";
import {
  CONVERSATION_MEDIA_TYPE,
  CONVERSATION_PICTURE_BOUNDS,
  type ConversationMediaType,
} from "@repo/features/conversation-picture-wire";
import type {
  DescriptionCommentActor,
  DescriptionCommentEntryKind,
  DescriptionCommentScope,
  DescriptionCommentStatus,
  MediaRegion,
} from "@repo/features/description-comment-wire";
import { INBOX_BOUNDS } from "@repo/features/inbox-wire";
import { PICTURE_BOUNDS } from "@repo/features/picture-wire";
import type { RecordingComparisonWire, RecordingMark } from "@repo/features/recording-wire";
import {
  MAX_MEDIA_FILE_BYTES,
  MP4_TYPE,
  PLAYABLE_VIDEO_TYPE,
  type PlayableVideoType,
} from "@repo/features/video-signature";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { INBOX_ATTACHMENT_KIND, type InboxAttachmentKind } from "../storage-vocabulary.js";
import { bound, literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";
import { composerDraft } from "./composer-draft.js";
import { inboxItem } from "./inbox.js";
import { inboxMessage } from "./inbox-message.js";
import { conversations } from "./storage.js";
import { task } from "./task.js";

const keepsPhoneCopy = (table: { readonly contentType: AnyPgColumn }) =>
  sql`${table.contentType} in (${literal(CONVERSATION_MEDIA_TYPE.WEBM)}, ${literal(AUDIO_TYPE.OGG)})`;

const isAudio = (table: { readonly contentType: AnyPgColumn }) =>
  sql`${table.contentType} in (${sql.join(
    Object.values(AUDIO_TYPE).map((type) => literal(type)),
    sql`, `,
  )})`;

const PLAYED_TYPES = [
  CONVERSATION_MEDIA_TYPE.WEBM,
  CONVERSATION_MEDIA_TYPE.MP4,
  ...Object.values(AUDIO_TYPE),
] as const;

const isVideo = (table: { readonly contentType: AnyPgColumn }) =>
  sql`${table.contentType} in (${sql.join(
    PLAYED_TYPES.map((type) => literal(type)),
    sql`, `,
  )})`;

const isPdf = (table: { readonly contentType: AnyPgColumn }) =>
  sql`${table.contentType} = ${literal(AGENT_ATTACHMENT_TYPE.PDF)}`;

interface OwnerColumns {
  readonly inboxItemId: AnyPgColumn;
  readonly conversationId: AnyPgColumn;
  readonly descriptionCommentId: AnyPgColumn;
  readonly composerDraftId: AnyPgColumn;
}

const ownerColumns = (table: OwnerColumns) => [
  table.inboxItemId,
  table.conversationId,
  table.descriptionCommentId,
  table.composerDraftId,
];

export const ownedByTaskAlone = (table: OwnerColumns & { readonly taskId: AnyPgColumn }) =>
  sql`(${table.taskId} is not null and num_nonnulls(${sql.join(ownerColumns(table), sql`, `)}) = 0)`;

export const attachment = pgTable(
  "attachment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    inboxItemId: uuid("inbox_item_id").references(() => inboxItem.id, { onDelete: "cascade" }),
    inboxMessageId: uuid("inbox_message_id").references(() => inboxMessage.id, {
      onDelete: "cascade",
    }),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "cascade",
    }),
    descriptionCommentId: uuid("description_comment_id").references(
      (): AnyPgColumn => descriptionComment.id,
      { onDelete: "cascade" },
    ),
    composerDraftId: uuid("composer_draft_id").references(() => composerDraft.id, {
      onDelete: "cascade",
    }),
    kind: text("kind").$type<InboxAttachmentKind>(),
    name: text("name"),
    position: integer("position"),
    contentType: text("content_type")
      .$type<AgentAttachmentType | ConversationMediaType>()
      .notNull(),
    sha256: text("sha256"),
    width: integer("width"),
    height: integer("height"),
    byteCount: integer("byte_count").notNull(),
    blobKey: text("blob_key"),
    phoneBlobKey: text("phone_blob_key"),
    phoneByteCount: integer("phone_byte_count"),
    marks: jsonb("marks").$type<readonly RecordingMark[]>(),
    comparison: jsonb("comparison").$type<RecordingComparisonWire>(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    index("attachment_inbox_item")
      .on(table.inboxItemId)
      .where(sql`${table.inboxItemId} is not null`),
    index("attachment_inbox_message")
      .on(table.inboxMessageId)
      .where(sql`${table.inboxMessageId} is not null`),
    index("attachment_description_comment")
      .on(table.descriptionCommentId)
      .where(sql`${table.descriptionCommentId} is not null`),
    uniqueIndex("attachment_conversation_sha256").on(table.conversationId, table.sha256),
    index("attachment_task").on(table.taskId).where(sql`${table.taskId} is not null`),
    index("attachment_composer_draft")
      .on(table.composerDraftId)
      .where(sql`${table.composerDraftId} is not null`),
    check(
      "attachment_composer_draft_file",
      sql`${table.composerDraftId} is null or (${table.taskId} is null and ${table.organizationId} is not null and ${table.name} is not null and ${table.position} is not null and ${table.phoneBlobKey} is null and ${table.byteCount} <= ${bound(AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES)})`,
    ),
    check(
      "attachment_one_owner",
      sql`(num_nonnulls(${sql.join(ownerColumns(table), sql`, `)}) = 1 or ${ownedByTaskAlone(table)}) and (${table.inboxMessageId} is null or ${table.inboxItemId} is not null)`,
    ),
    check(
      "attachment_bytes_bound",
      sql`(${table.conversationId} is null or ${table.byteCount} <= ${bound(CONVERSATION_PICTURE_BOUNDS.MAX_IMAGE_BYTES)} or (${isVideo(table)} and ${table.byteCount} <= ${bound(MAX_MEDIA_FILE_BYTES)})) and (not ${ownedByTaskAlone(table)} or ${table.byteCount} <= ${bound(PICTURE_BOUNDS.MAX_BYTES)} or (${isVideo(table)} and ${table.byteCount} <= ${bound(MAX_MEDIA_FILE_BYTES)}) or (${isPdf(table)} and ${table.byteCount} <= ${bound(AGENT_BOUNDS.MAX_PDF_BYTES)}))`,
    ),
    check(
      "attachment_description_comment_file",
      sql`${table.descriptionCommentId} is null or (${table.organizationId} is not null and ${table.name} is not null and ${table.position} is not null and ${table.byteCount} <= ${bound(AGENT_BOUNDS.MAX_PDF_BYTES)})`,
    ),
    check(
      "attachment_phone_copy",
      sql`(${table.phoneBlobKey} is null and ${table.phoneByteCount} is null) or (${keepsPhoneCopy(table)} and ${table.phoneByteCount} <= ${bound(MAX_MEDIA_FILE_BYTES)})`,
    ),
    check(
      "attachment_storage",
      sql`${table.blobKey} is not null and (${table.phoneBlobKey} is null) = (${table.phoneByteCount} is null)`,
    ),
    check(
      "attachment_conversation_picture",
      sql`${table.conversationId} is null or (${table.sha256} is not null and ${table.width} is not null and ${table.height} is not null)`,
    ),
    check(
      "attachment_inbox_kind",
      sql`(${table.inboxItemId} is null and ${table.kind} is null) or (${table.inboxItemId} is not null and ((${table.kind} = ${literal(INBOX_ATTACHMENT_KIND.IMAGE)} and ${table.byteCount} <= ${bound(INBOX_BOUNDS.MAX_IMAGE_BYTES)} and ${table.name} is null and ${table.position} is null and ${table.inboxMessageId} is null) or (${table.kind} = ${literal(INBOX_ATTACHMENT_KIND.ANSWER)} and ${table.byteCount} <= ${bound(AGENT_BOUNDS.MAX_PDF_BYTES)} and ${table.name} is not null and ${table.position} is not null and ${table.inboxMessageId} is null) or (${table.kind} = ${literal(INBOX_ATTACHMENT_KIND.MESSAGE)} and (${table.byteCount} <= ${bound(AGENT_BOUNDS.MAX_PDF_BYTES)} or (${isVideo(table)} and ${table.byteCount} <= ${bound(MAX_MEDIA_FILE_BYTES)})) and ${table.name} is not null and ${table.position} is not null and ${table.inboxMessageId} is not null)))`,
    ),
    index("attachment_organization_id")
      .on(table.organizationId)
      .where(sql`${table.organizationId} is not null`),
    index("attachment_user_id").on(table.userId).where(sql`${table.userId} is not null`),
  ],
);

export function phoneCopyContentType() {
  return sql<
    typeof AUDIO_TYPE.M4A | typeof MP4_TYPE
  >`case when ${isAudio(attachment)} then ${literal(AUDIO_TYPE.M4A)} else ${literal(MP4_TYPE)} end`;
}

export function servedColumns(playable: PlayableVideoType) {
  if (playable === PLAYABLE_VIDEO_TYPE.WEBM) {
    return { contentType: attachment.contentType, blobKey: attachment.blobKey };
  }

  return {
    contentType: sql<string>`case when ${attachment.phoneBlobKey} is null then ${attachment.contentType} else ${phoneCopyContentType()} end`,
    blobKey: sql<string | null>`coalesce(${attachment.phoneBlobKey}, ${attachment.blobKey})`,
  };
}

export const descriptionCommentThread = pgTable(
  "description_comment_thread",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    attachmentId: uuid("attachment_id").references(() => attachment.id, { onDelete: "cascade" }),
    scope: text("scope").$type<DescriptionCommentScope>().notNull(),
    quote: text("quote").notNull(),
    anchorFrom: integer("anchor_from"),
    anchorTo: integer("anchor_to"),
    section: text("section").notNull(),
    pageId: uuid("page_id"),
    pageVersion: integer("page_version"),
    pageElement: text("page_element"),
    mediaId: text("media_id"),
    mediaRegion: jsonb("media_region").$type<MediaRegion>(),
    mediaTimestampMs: integer("media_timestamp_ms"),
    status: text("status").$type<DescriptionCommentStatus>().notNull(),
    revision: integer("revision").notNull(),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (table) => [
    index("description_comment_thread_task_created").on(table.taskId, table.createdAt),
    index("description_comment_thread_task_media")
      .on(table.taskId, table.mediaId)
      .where(sql`${table.mediaId} is not null`),
    index("description_comment_thread_attachment")
      .on(table.attachmentId, table.createdAt)
      .where(sql`${table.attachmentId} is not null`),
    index("description_comment_thread_workspace").on(table.workspaceId),
    index("description_comment_thread_on_page")
      .on(table.pageId, table.createdAt)
      .where(sql`${table.pageId} is not null`),
    check(
      "description_comment_thread_home",
      sql`${table.taskId} is not null or ${table.attachmentId} is not null or ${table.pageId} is not null`,
    ),
    check(
      "description_comment_thread_page",
      sql`(${table.pageId} is null) = (${table.pageVersion} is null) and (${table.pageElement} is null or ${table.pageId} is not null)`,
    ),
    check(
      "description_comment_thread_media",
      sql`(${table.mediaId} is null or (${table.pageId} is null and ${table.anchorFrom} is null and ${table.anchorTo} is null)) and ((${table.mediaRegion} is null and ${table.mediaTimestampMs} is null) or ${table.mediaId} is not null) and (${table.mediaTimestampMs} is null or ${table.mediaTimestampMs} >= 0)`,
    ),
  ],
);

export const descriptionComment = pgTable(
  "description_comment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => descriptionCommentThread.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    kind: text("kind").$type<DescriptionCommentEntryKind>().notNull(),
    actor: text("actor").$type<DescriptionCommentActor>().notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    words: text("words"),
    askedActor: text("asked_actor").$type<DescriptionCommentActor>(),
    askedAgentId: uuid("asked_agent_id").references(() => agentTable.id, {
      onDelete: "set null",
    }),
    clientKey: text("client_key"),
    createdAt: timestamptz("created_at").notNull(),
    editedAt: timestamptz("edited_at"),
  },
  (table) => [
    index("description_comment_thread_seq").on(table.threadId, table.seq),
    index("description_comment_task").on(table.taskId),
    index("description_comment_workspace").on(table.workspaceId),
    uniqueIndex("description_comment_client_key")
      .on(table.workspaceId, table.clientKey)
      .where(sql`${table.clientKey} is not null`),
    index("description_comment_agent_id")
      .on(table.agentId)
      .where(sql`${table.agentId} is not null`),
    index("description_comment_asked_agent_id")
      .on(table.askedAgentId)
      .where(sql`${table.askedAgentId} is not null`),
    index("description_comment_user_id").on(table.userId).where(sql`${table.userId} is not null`),
  ],
);
