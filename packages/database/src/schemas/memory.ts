import { sql } from "drizzle-orm";
import { index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz, tsvector } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";
import { messages } from "./storage.js";

export const memory = pgTable(
  "memory",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    text: text("text").notNull(),
    search: tsvector("search").notNull().generatedAlwaysAs(sql`to_tsvector('english', text)`),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "set null" }),
    managerId: uuid("manager_id").references(() => agentTable.id, { onDelete: "cascade" }),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
    pinnedAt: timestamptz("pinned_at"),
  },
  (table) => [
    index("memory_organization_updated").on(table.organizationId, table.updatedAt),
    index("memory_agent").on(table.agentId).where(sql`${table.agentId} is not null`),
    index("memory_manager").on(table.managerId).where(sql`${table.managerId} is not null`),
    index("memory_message").on(table.messageId).where(sql`${table.messageId} is not null`),
    index("memory_search").using("gin", table.search),
  ],
);

export const memoryRecall = pgTable(
  "memory_recall",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    memoryId: uuid("memory_id")
      .notNull()
      .references(() => memory.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "cascade" }),
    recalledAt: timestamptz("recalled_at").notNull(),
  },
  (table) => [
    index("memory_recall_memory_recalled").on(table.memoryId, table.recalledAt),
    index("memory_recall_organization_recalled").on(table.organizationId, table.recalledAt),
    index("memory_recall_agent").on(table.agentId).where(sql`${table.agentId} is not null`),
    index("memory_recall_message").on(table.messageId).where(sql`${table.messageId} is not null`),
  ],
);
