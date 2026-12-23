import { index, integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization } from "./auth.js";
import { repositoryId } from "./github-repository.js";

export const redPullRequestNotice = pgTable(
  "red_pull_request_notice",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    repositoryId: repositoryId(),
    number: integer("number").notNull(),
    day: text("day").notNull(),
    managerAgentId: uuid("manager_agent_id").references(() => agentTable.id, {
      onDelete: "set null",
    }),
    noticedAt: timestamptz("noticed_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.repository, table.number, table.day] }),
    index("red_pull_request_notice_repository_id").on(table.repositoryId),
    index("red_pull_request_notice_day").on(table.day),
  ],
);
