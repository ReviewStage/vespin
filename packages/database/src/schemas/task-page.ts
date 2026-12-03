import type { PageShower } from "@repo/features/page-wire";
import { index, integer, jsonb, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization } from "./auth.js";
import { task } from "./task.js";

/**
 * task-page.ts -- the pages agents and the brain showed, one row per version of a page, each in its workspace.
 *
 * A page stands in its workspace (`workspace_id`), which every read gates
 * on. `task_id` and `agent_id` are its origin, where it was shown: a task's
 * pages are listed by it and deleted with it, a page shown on no task lasts
 * until its workspace goes, and an agent's deletion only clears its name.
 * `workspace_id` is nullable until every service writing it has deployed; a
 * later migration makes it NOT NULL.
 */
export const taskPageVersion = pgTable(
  "task_page_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id").references(() => organization.id, { onDelete: "cascade" }),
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
    unique("task_page_version_page_version").on(table.pageId, table.version),
    index("task_page_version_task").on(table.taskId),
    index("task_page_version_agent").on(table.agentId),
    index("task_page_version_workspace").on(table.workspaceId),
  ],
);
