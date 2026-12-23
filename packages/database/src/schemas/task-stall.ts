import { integer, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { work } from "./domains.js";
import { task } from "./task.js";

export const taskStall = work.table("stall", {
  taskId: uuid("task_id")
    .primaryKey()
    .references(() => task.id, { onDelete: "cascade" }),
  nudgedAt: timestamptz("nudged_at").notNull(),
  nudgedAgentId: uuid("nudged_agent_id").references(() => agentTable.id, { onDelete: "set null" }),
  nudgeLineId: text("nudge_line_id"),
  nudges: integer("nudges").notNull().default(1),
  escalatedAt: timestamptz("escalated_at"),
});
