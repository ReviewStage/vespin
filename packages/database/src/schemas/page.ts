import { index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";
import { organization } from "./auth.js";
import { task } from "./task.js";

export const page = pgTable(
  "page",
  {
    id: uuid("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [
    index("page_organization").on(table.organizationId),
    index("page_task").on(table.taskId),
  ],
);
