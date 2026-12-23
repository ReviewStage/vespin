import { sql } from "drizzle-orm";
import { bigint, check, index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { githubRepository } from "./github-repository.js";
import { task } from "./task.js";

export const pin = pgTable(
  "pin",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    githubRepositoryId: bigint("github_repository_id", { mode: "number" }).references(
      () => githubRepository.id,
      { onDelete: "cascade" },
    ),
    position: text("position"),
    pinnedAt: timestamptz("pinned_at").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("pin_user_agent")
      .on(table.userId, table.agentId)
      .where(sql`${table.agentId} is not null`),
    uniqueIndex("pin_user_task")
      .on(table.userId, table.taskId)
      .where(sql`${table.taskId} is not null`),
    uniqueIndex("pin_user_github_repository")
      .on(table.userId, table.githubRepositoryId)
      .where(sql`${table.githubRepositoryId} is not null`),
    index("pin_agent").on(table.agentId),
    index("pin_task").on(table.taskId),
    index("pin_github_repository").on(table.githubRepositoryId),
    check(
      "pin_subject",
      sql`num_nonnulls(${table.agentId}, ${table.taskId}, ${table.githubRepositoryId}) = 1`,
    ),
  ],
);
