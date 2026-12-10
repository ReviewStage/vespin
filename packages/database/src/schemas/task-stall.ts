import { pgTable, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { task } from "./task.js";

export const taskStall = pgTable("task_stall", {
  taskId: uuid("task_id")
    .primaryKey()
    .references(() => task.id, { onDelete: "cascade" }),
  nudgedAt: timestamptz("nudged_at").notNull(),
  escalatedAt: timestamptz("escalated_at"),
});
