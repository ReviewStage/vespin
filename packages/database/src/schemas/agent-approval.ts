import type {
  AgentPendingApproval,
  ApprovalSettledBy,
  ApprovalStatus,
} from "@repo/features/agent-approval-wire";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  index,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { conversations, turns } from "./storage.js";

export const agentApproval = pgTable(
  "agent_approval",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    turnId: uuid("turn_id")
      .notNull()
      .references((): AnyPgColumn => turns.id, { onDelete: "cascade" }),
    requestId: text("request_id").notNull(),
    toolUseId: text("tool_use_id").notNull(),
    ask: jsonb("ask").$type<AgentPendingApproval>().notNull(),
    status: text("status").$type<ApprovalStatus>().notNull(),
    settledBy: text("settled_by").$type<ApprovalSettledBy>(),
    decidedByUserId: text("decided_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    settledAt: timestamptz("settled_at"),
    confirmedAt: timestamptz("confirmed_at"),
  },
  (table) => [
    uniqueIndex("agent_approval_request").on(table.conversationId, table.requestId),
    index("agent_approval_pending")
      .on(table.agentId, table.createdAt)
      .where(sql`${table.settledAt} is null`),
    index("agent_approval_turn_pending").on(table.turnId).where(sql`${table.settledAt} is null`),
    index("agent_approval_decided_by_user_id")
      .on(table.decidedByUserId)
      .where(sql`${table.decidedByUserId} is not null`),
    index("agent_approval_agent_id").on(table.agentId),
    index("agent_approval_turn_id").on(table.turnId),
  ],
);
