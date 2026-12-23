import type {
  DescriptionCommentActor,
  DescriptionCommentEntryKind,
} from "@repo/features/description-comment-wire";
import type { InboxAnswers, InboxReadAsk, InboxSlackAuthor } from "@repo/features/inbox-wire";
import type { ManagerChatAttachment, ManagerChatIntent } from "@repo/features/manager-chat-live";
import type { MessageRole, StoredMessageMetadata } from "@repo/wire";
import type { StoredUIMessage } from "@repo/wire/ui-messages";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { MESSAGE_SENDER, type MessageSender } from "../storage-vocabulary.js";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { inboxItem } from "./inbox.js";
import { turnlessUserLine, turns } from "./storage.js";
import { thread } from "./thread.js";

export interface MessageNamedAuthor {
  readonly name: string;
}

export interface MessageEdit {
  readonly text: string;
  readonly written_at: string;
  readonly replaced_at: string;
}

export const message = pgTable(
  "message",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references((): AnyPgColumn => thread.id, { onDelete: "cascade" }),
    seq: bigint("seq", { mode: "number" }).notNull(),
    clientKey: text("client_key"),
    chatId: text("chat_id"),
    inboxItemId: uuid("inbox_item_id").references(() => inboxItem.id, { onDelete: "cascade" }),
    role: text("role").$type<MessageRole>().notNull(),
    entryKind: text("entry_kind").$type<DescriptionCommentEntryKind>(),
    authorKind: text("author_kind").$type<MessageSender>(),
    authorUserId: text("author_user_id").references(() => user.id, { onDelete: "set null" }),
    authorAgentId: uuid("author_agent_id"),
    authorAutomationId: uuid("author_automation_id"),
    authorModel: text("author_model"),
    externalAuthor: jsonb("external_author").$type<InboxSlackAuthor | MessageNamedAuthor>(),
    viaClientId: text("via_client_id"),
    addresseeUserId: text("addressee_user_id").references(() => user.id, { onDelete: "set null" }),
    askedActor: text("asked_actor").$type<DescriptionCommentActor>(),
    askedAgentId: uuid("asked_agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    parts: jsonb("parts").$type<StoredUIMessage["parts"]>(),
    metadata: jsonb("metadata").$type<StoredMessageMetadata>(),
    text: text("text"),
    itemText: text("item_text"),
    ask: jsonb("ask").$type<InboxReadAsk>(),
    answers: jsonb("answers").$type<InboxAnswers>(),
    attachments: jsonb("attachments").$type<readonly ManagerChatAttachment[]>(),
    editHistory: jsonb("edit_history").$type<readonly MessageEdit[]>(),
    intent: text("intent").$type<ManagerChatIntent>(),
    suggestion: text("suggestion"),
    broadcast: boolean("broadcast").notNull().default(false),
    growing: boolean("growing").notNull().default(false),
    turnId: uuid("turn_id").references(() => turns.id, { onDelete: "set null" }),
    awaitsTurnId: uuid("awaits_turn_id"),
    takenAfterStep: integer("taken_after_step"),
    lineId: uuid("line_id"),
    revision: bigint("revision", { mode: "number" }),
    createdAt: timestamptz("created_at").notNull(),
    placedAt: timestamptz("placed_at"),
    finishedAt: timestamptz("finished_at"),
    editedAt: timestamptz("edited_at"),
    withdrawnAt: timestamptz("withdrawn_at"),
    pinnedAt: timestamptz("pinned_at"),
    pinnedByUserId: text("pinned_by_user_id").references(() => user.id, { onDelete: "set null" }),
    pinnedByAgentId: uuid("pinned_by_agent_id").references(() => agentTable.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    unique("message_thread_seq").on(table.threadId, table.seq),
    uniqueIndex("message_thread_client_key")
      .on(table.threadId, table.clientKey)
      .where(sql`${table.clientKey} is not null and ${table.inboxItemId} is null`),
    uniqueIndex("message_inbox_item_client_key")
      .on(table.inboxItemId, table.clientKey)
      .where(sql`${table.clientKey} is not null and ${table.inboxItemId} is not null`),
    index("message_inbox_item_created")
      .on(table.inboxItemId, table.createdAt)
      .where(sql`${table.inboxItemId} is not null`),
    index("message_chat").on(table.chatId).where(sql`${table.chatId} is not null`),
    index("message_thread_revision")
      .on(table.threadId, table.revision)
      .where(sql`${table.revision} is not null`),
    index("message_awaiting_line")
      .on(table.threadId, table.seq)
      .where(sql`${turnlessUserLine(table)} and ${table.placedAt} is not null`),
    index("message_turn").on(table.turnId).where(sql`${table.turnId} is not null`),
    index("message_author_user")
      .on(table.authorUserId)
      .where(sql`${table.authorUserId} is not null`),
    index("message_addressee_user")
      .on(table.addresseeUserId)
      .where(sql`${table.addresseeUserId} is not null`),
    index("message_asked_agent")
      .on(table.askedAgentId)
      .where(sql`${table.askedAgentId} is not null`),
    index("message_pinned")
      .on(table.threadId, table.pinnedAt.desc())
      .where(sql`${table.pinnedAt} is not null`),
    index("message_pinned_by_user")
      .on(table.pinnedByUserId)
      .where(sql`${table.pinnedByUserId} is not null`),
    index("message_pinned_by_agent")
      .on(table.pinnedByAgentId)
      .where(sql`${table.pinnedByAgentId} is not null`),
    check(
      "message_author",
      sql`(${table.authorAgentId} is null or ${table.authorKind} is not distinct from ${literal(MESSAGE_SENDER.AGENT)}) and (${table.authorAutomationId} is null or ${table.authorKind} is not distinct from ${literal(MESSAGE_SENDER.AUTOMATION)})`,
    ),
    check(
      "message_pin",
      sql`num_nonnulls(${table.pinnedByUserId}, ${table.pinnedByAgentId}) <= 1 and (${table.pinnedAt} is not null or num_nonnulls(${table.pinnedByUserId}, ${table.pinnedByAgentId}) = 0)`,
    ),
  ],
);
