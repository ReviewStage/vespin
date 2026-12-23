import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { sql } from "drizzle-orm";
import { check, foreignKey, index, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { comms } from "./domains.js";
import { inboxMessage } from "./inbox-message.js";

export const managerChatPin = comms.table(
  "manager_chat_pin",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    messageId: text("message_id"),
    inboxMessageId: uuid("inbox_message_id").references(() => inboxMessage.id, {
      onDelete: "cascade",
    }),
    pinnedByKind: text("pinned_by_kind").$type<ManagerChatAuthor>().notNull(),
    pinnedByUserId: text("pinned_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    pinnedAt: timestamptz("pinned_at").notNull(),
  },
  (table) => [
    uniqueIndex("manager_chat_pin_chat_message")
      .on(table.agentId, table.messageId)
      .where(sql`${table.messageId} is not null`),
    uniqueIndex("manager_chat_pin_inbox_message")
      .on(table.inboxMessageId)
      .where(sql`${table.inboxMessageId} is not null`),
    check(
      "manager_chat_pin_target",
      sql`${table.messageId} is not null or ${table.inboxMessageId} is not null`,
    ),
    foreignKey({
      name: "manager_chat_pin_message",
      columns: [table.agentId, table.messageId],
      foreignColumns: [inboxMessage.agentId, inboxMessage.chatId],
    }).onDelete("cascade"),
    index("manager_chat_pin_newest").on(table.agentId, table.pinnedAt),
    index("manager_chat_pin_user")
      .on(table.pinnedByUserId)
      .where(sql`${table.pinnedByUserId} is not null`),
    check(
      "manager_chat_pin_pinner",
      sql`${table.pinnedByKind} in (${literal(MANAGER_CHAT_AUTHOR.PERSON)}, ${literal(MANAGER_CHAT_AUTHOR.AGENT)}) and (${table.pinnedByKind} = ${literal(MANAGER_CHAT_AUTHOR.PERSON)} or ${table.pinnedByUserId} is null)`,
    ),
  ],
);
