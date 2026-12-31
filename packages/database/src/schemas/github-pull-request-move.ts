import { bigint, index, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { githubRepository } from "./github-repository.js";

export const githubPullRequestMove = pgTable(
  "github_pull_request_move",
  {
    repositoryId: bigint("repository_id", { mode: "number" })
      .notNull()
      .references(() => githubRepository.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    headRef: text("head_ref"),
    headSha: text("head_sha"),
    movedAt: timestamptz("moved_at").notNull(),
    overviewMovedAt: timestamptz("overview_moved_at"),
  },
  (table) => [
    primaryKey({ columns: [table.repositoryId, table.number] }),
    index("github_pull_request_move_head").on(table.repositoryId, table.headRef),
  ],
);
