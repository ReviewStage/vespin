import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatAttachment,
  type ManagerChatAuthor,
} from "@repo/features/manager-chat-live";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { turns } from "./storage.js";

export const managerChatMessage = pgTable(
  "manager_chat_message",
  {
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    authorKind: text("author_kind").$type<ManagerChatAuthor>().notNull(),
    authorUserId: text("author_user_id").references(() => user.id, { onDelete: "set null" }),
    authorName: text("author_name").notNull(),
    text: text("text").notNull(),
    attachments: jsonb("attachments")
      .$type<readonly ManagerChatAttachment[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    threadRoot: text("thread_root"),
    broadcast: boolean("broadcast").notNull().default(false),
    turnId: uuid("turn_id").references(() => turns.id, { onDelete: "set null" }),
    lineId: uuid("line_id"),
    inboxMessageId: uuid("inbox_message_id"),
    clientKey: text("client_key").notNull(),
    createdAt: timestamptz("created_at").notNull(),
    editedAt: timestamptz("edited_at"),
  },
  (table) => [
    primaryKey({ columns: [table.agentId, table.id] }),
    foreignKey({
      name: "manager_chat_message_thread_root",
      columns: [table.agentId, table.threadRoot],
      foreignColumns: [table.agentId, table.id],
    }).onDelete("cascade"),
    uniqueIndex("manager_chat_message_client_key").on(table.agentId, table.clientKey),
    index("manager_chat_message_agent_seq").on(table.agentId, table.seq),
    index("manager_chat_message_thread_seq")
      .on(table.agentId, table.threadRoot, table.seq)
      .where(sql`${table.threadRoot} is not null`),
    index("manager_chat_message_turn").on(table.turnId).where(sql`${table.turnId} is not null`),
    check(
      "manager_chat_message_author",
      sql`${table.authorKind} in (${literal(MANAGER_CHAT_AUTHOR.PERSON)}, ${literal(MANAGER_CHAT_AUTHOR.AGENT)}) and (${table.authorKind} = ${literal(MANAGER_CHAT_AUTHOR.PERSON)} or ${table.authorUserId} is null)`,
    ),
    check(
      "manager_chat_message_thread",
      sql`(${table.threadRoot} is null or ${table.threadRoot} <> ${table.id}) and (${table.broadcast} = false or ${table.threadRoot} is not null)`,
    ),
  ],
);
