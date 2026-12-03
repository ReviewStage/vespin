import type { PageShower } from "@repo/features/page-wire";
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { task } from "./task.js";

/**
 * task-page.ts -- the pages agents and the brain showed on a task, or a Manager in its chat, one row per version of a page.
 *
 * A page is an interactive HTML document an agent wrote, and it has no row
 * of its own: its versions share its id, numbered from one, and
 * the newest names it. Each version is written once and never changed, so an
 * earlier one reads as it was shown. A version also has an id of its own, so
 * one version can be named alone, as a link to it would name it, and says who
 * showed it, the brain or a coding agent by its id, named as it is read. The HTML is
 * stored as written, like the plan's own text, readable by an operator and
 * kept the developer's own by what it hangs off.
 *
 * A page stands on the task whoever showed it worked on, read by the task's
 * rule of who may read it, whoever showed it. Every version a coding agent
 * showed names it in `agent_id` as well, so the agent's own work is found by
 * it; one the brain showed, or one shown before the column, names none. A
 * Manager stands on no task, so a page it shows stands on the Manager itself
 * (`manager_id`), read by the Manager's rule of who may read it, as its chat
 * is; exactly one of the two owners stands.
 *
 * Rows go with their task, as its agents do (`agent.task_id`), or with their
 * Manager. An agent's deletion only clears its name from a task's versions,
 * as a plan revision's and a comment's are cleared, so a task's page never
 * loses a version from the middle of its run.
 */
export const taskPageVersion = pgTable(
  "task_page_version",
  {
    /** The version's own id. */
    id: uuid("id").primaryKey().defaultRandom(),
    /** The task the page stands on; null for a page a Manager showed in its chat. */
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    /** The Manager the page stands on, which showed it in its chat; null for a page on a task. */
    managerId: uuid("manager_id").references(() => agentTable.id, { onDelete: "cascade" }),
    /** The coding agent that showed the version; null for one shown before it was kept. */
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    /** The page the version is of, the same on each of its versions. */
    pageId: uuid("page_id").notNull(),
    /** The version's number within its page, from one. */
    version: integer("version").notNull(),
    title: text("title").notNull(),
    /** The page's whole HTML document, as the agent wrote it. */
    html: text("html").notNull(),
    /** Who showed the version, a coding agent by its id (`PageShower`); null for one shown before it was kept. */
    shownBy: jsonb("shown_by").$type<PageShower>(),
    at: timestamptz("at").notNull(),
  },
  (table) => [
    unique("task_page_version_page_version").on(table.pageId, table.version),
    // A plan's pages are read together, each by its newest version.
    index("task_page_version_task").on(table.taskId),
    // An agent's deletion clears its name from the versions it showed.
    index("task_page_version_agent").on(table.agentId),
    // A Manager's pages are read together, and go with it.
    index("task_page_version_manager").on(table.managerId),
    // A page stands on a task or on a Manager, never on both or on nothing.
    check("task_page_version_owner", sql`num_nonnulls(${table.taskId}, ${table.managerId}) = 1`),
  ],
);
