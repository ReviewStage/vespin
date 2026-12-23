import type { HostedApiError } from "@repo/features";
import type { QueuePause } from "@repo/features/agent-queue-wire";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz, updatedAt } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { agents } from "./domains.js";

export const queuedMessage = agents.table(
  "queued_message",
  {
    id: uuid("id").primaryKey(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    text: text("text").notNull(),
    attachments:
      jsonb("attachments").$type<readonly (AgentAttachment & { readonly id: string })[]>(),
    editing: boolean("editing").notNull().default(false),
    claimedAt: timestamptz("claimed_at"),
    sendKey: text("send_key"),
    line: jsonb("line").$type<unknown>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("queued_message_agent_position").on(table.agentId, table.position),
    uniqueIndex("queued_message_agent_send_key")
      .on(table.agentId, table.sendKey)
      .where(sql`${table.sendKey} is not null`),
  ],
);

export const agentQueue = agents.table("queue", {
  agentId: uuid("agent_id")
    .primaryKey()
    .references(() => agentTable.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  pausedBecause: text("paused_because").$type<QueuePause>(),
  pausedRefusal: text("paused_refusal").$type<HostedApiError>(),
});
