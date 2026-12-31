import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { sql } from "drizzle-orm";
import { check, foreignKey, index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { inboxMessage } from "./inbox-message.js";

export const managerChatReaction = pgTable(
  "manager_chat_reaction",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    messageId: text("message_id"),
    inboxMessageId: uuid("inbox_message_id").references(() => inboxMessage.id, {
      onDelete: "cascade",
    }),
    reactorKind: text("reactor_kind").$type<ManagerChatAuthor>().notNull(),
    reactorUserId: text("reactor_user_id").references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    emoji: text("emoji").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    foreignKey({
      name: "manager_chat_reaction_message",
      columns: [table.agentId, table.messageId],
      foreignColumns: [inboxMessage.agentId, inboxMessage.chatId],
    }).onDelete("cascade"),
    index("manager_chat_reaction_of_message").on(table.agentId, table.messageId),
    index("manager_chat_reaction_of_inbox_message")
      .on(table.inboxMessageId)
      .where(sql`${table.inboxMessageId} is not null`),
    uniqueIndex("manager_chat_reaction_message_member")
      .on(table.inboxMessageId, table.kind, table.reactorUserId)
      .where(sql`${table.inboxMessageId} is not null and ${table.reactorUserId} is not null`),
    uniqueIndex("manager_chat_reaction_message_manager")
      .on(table.inboxMessageId, table.kind)
      .where(sql`${table.inboxMessageId} is not null and ${table.reactorUserId} is null`),
    uniqueIndex("manager_chat_reaction_member")
      .on(table.agentId, table.messageId, table.kind, table.reactorUserId)
      .where(sql`${table.reactorUserId} is not null`),
    uniqueIndex("manager_chat_reaction_manager")
      .on(table.agentId, table.messageId, table.kind)
      .where(sql`${table.reactorUserId} is null`),
    index("manager_chat_reaction_user")
      .on(table.reactorUserId)
      .where(sql`${table.reactorUserId} is not null`),
    check(
      "manager_chat_reaction_reactor",
      sql`(${table.reactorKind} = ${literal(MANAGER_CHAT_AUTHOR.PERSON)} and ${table.reactorUserId} is not null) or (${table.reactorKind} = ${literal(MANAGER_CHAT_AUTHOR.AGENT)} and ${table.reactorUserId} is null)`,
    ),
    check(
      "manager_chat_reaction_target",
      sql`${table.messageId} is not null or ${table.inboxMessageId} is not null`,
    ),
    check("manager_chat_reaction_kind", sql`${table.kind} <> '' and ${table.emoji} <> ''`),
  ],
);
