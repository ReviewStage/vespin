import type {
  DescriptionCommentScope,
  DescriptionCommentStatus,
  MediaRegion,
} from "@repo/features/description-comment-wire";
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
import { MESSAGE_THREAD_KIND, type MessageThreadKind } from "../message-vocabulary.js";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { attachment } from "./attachment.js";
import { organization } from "./auth.js";
import { inboxItem } from "./inbox.js";
import type { InboxThreadSummary } from "./inbox-message.js";
import { message } from "./message.js";
import { conversations } from "./storage.js";
import { task } from "./task.js";

export const thread = pgTable(
  "thread",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    kind: text("kind").$type<MessageThreadKind>().notNull(),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "cascade",
    }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    parentMessageId: uuid("parent_message_id").references((): AnyPgColumn => message.id, {
      onDelete: "cascade",
    }),
    inboxItemId: uuid("inbox_item_id").references(() => inboxItem.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    attachmentId: uuid("attachment_id").references(() => attachment.id, { onDelete: "cascade" }),
    pageId: uuid("page_id"),
    pageVersion: integer("page_version"),
    pageElement: text("page_element"),
    scope: text("scope").$type<DescriptionCommentScope>(),
    quote: text("quote"),
    anchorFrom: integer("anchor_from"),
    anchorTo: integer("anchor_to"),
    section: text("section"),
    mediaId: text("media_id"),
    mediaRegion: jsonb("media_region").$type<MediaRegion>(),
    mediaTimestampMs: integer("media_timestamp_ms"),
    status: text("status").$type<DescriptionCommentStatus>(),
    revision: integer("revision"),
    threadSummary: jsonb("thread_summary").$type<InboxThreadSummary>(),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at"),
  },
  (table) => [
    uniqueIndex("thread_conversation")
      .on(table.conversationId)
      .where(sql`${table.conversationId} is not null`),
    uniqueIndex("thread_agent_chat")
      .on(table.agentId)
      .where(sql`${table.agentId} is not null and ${table.parentMessageId} is null`),
    index("thread_agent").on(table.agentId).where(sql`${table.agentId} is not null`),
    uniqueIndex("thread_parent_message")
      .on(table.parentMessageId)
      .where(sql`${table.parentMessageId} is not null`),
    uniqueIndex("thread_inbox_item")
      .on(table.inboxItemId)
      .where(sql`${table.inboxItemId} is not null`),
    index("thread_task_created")
      .on(table.taskId, table.createdAt)
      .where(sql`${table.taskId} is not null`),
    index("thread_attachment_created")
      .on(table.attachmentId, table.createdAt)
      .where(sql`${table.attachmentId} is not null`),
    index("thread_page_created")
      .on(table.pageId, table.createdAt)
      .where(sql`${table.pageId} is not null`),
    index("thread_organization").on(table.organizationId),
    check(
      "thread_organization_known",
      sql`${table.organizationId} is not null or ${table.kind} = ${literal(MESSAGE_THREAD_KIND.TRANSCRIPT)}`,
    ),
    check(
      "thread_anchor",
      sql`case ${table.kind}
        when ${literal(MESSAGE_THREAD_KIND.TRANSCRIPT)} then ${table.conversationId} is not null and num_nonnulls(${table.agentId}, ${table.inboxItemId}, ${table.taskId}, ${table.attachmentId}, ${table.pageId}) = 0
        when ${literal(MESSAGE_THREAD_KIND.MANAGER_CHAT)} then ${table.agentId} is not null and num_nonnulls(${table.conversationId}, ${table.inboxItemId}, ${table.taskId}, ${table.attachmentId}, ${table.pageId}) = 0
        when ${literal(MESSAGE_THREAD_KIND.INBOX)} then ${table.inboxItemId} is not null and num_nonnulls(${table.conversationId}, ${table.agentId}, ${table.taskId}, ${table.attachmentId}, ${table.pageId}) = 0
        when ${literal(MESSAGE_THREAD_KIND.DESCRIPTION_COMMENT)} then num_nonnulls(${table.taskId}, ${table.attachmentId}, ${table.pageId}) > 0 and num_nonnulls(${table.conversationId}, ${table.agentId}, ${table.inboxItemId}) = 0
        else false end`,
    ),
    check(
      "thread_parent",
      sql`(${table.parentMessageId} is null and ${table.threadSummary} is null) or ${table.kind} = ${literal(MESSAGE_THREAD_KIND.MANAGER_CHAT)}`,
    ),
    check(
      "thread_comment_anchor",
      sql`case when ${table.kind} = ${literal(MESSAGE_THREAD_KIND.DESCRIPTION_COMMENT)} then num_nulls(${table.scope}, ${table.quote}, ${table.section}, ${table.status}, ${table.revision}, ${table.updatedAt}) = 0 else num_nonnulls(${table.scope}, ${table.quote}, ${table.anchorFrom}, ${table.anchorTo}, ${table.section}, ${table.pageVersion}, ${table.pageElement}, ${table.mediaId}, ${table.mediaRegion}, ${table.mediaTimestampMs}, ${table.status}, ${table.revision}, ${table.updatedAt}) = 0 end`,
    ),
  ],
);
