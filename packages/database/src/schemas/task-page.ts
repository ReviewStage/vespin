import type { PageShower } from "@repo/features/page-wire";
import {
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization } from "./auth.js";
import { task } from "./task.js";

export const taskPageVersion = pgTable(
  "task_page_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    pageId: uuid("page_id").notNull(),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    html: text("html").notNull(),
    shownBy: jsonb("shown_by").$type<PageShower>(),
    at: timestamptz("at").notNull(),
  },
  (table) => [
    foreignKey({
      name: "task_page_version_task_organization_fk",
      columns: [table.taskId, table.workspaceId],
      foreignColumns: [task.id, task.organizationId],
    })
      .onUpdate("cascade")
      .onDelete("cascade"),
    unique("task_page_version_page_version").on(table.pageId, table.version),
    index("task_page_version_task").on(table.taskId),
    index("task_page_version_agent").on(table.agentId),
    index("task_page_version_workspace").on(table.workspaceId),
  ],
);
