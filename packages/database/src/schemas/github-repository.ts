import { sql } from "drizzle-orm";
import { bigint, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";

export const githubRepository = pgTable(
  "github_repository",
  {
    id: bigint("id", { mode: "number" }).primaryKey(),
    fullName: text("full_name").notNull(),
    githubUpdatedAt: timestamptz("github_updated_at").notNull(),
  },
  (table) => [uniqueIndex("github_repository_full_name_lower").on(sql`lower(${table.fullName})`)],
);

export const cleanupGithubRepositoryDedupe = pgTable("_cleanup_github_repository_dedupe", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  fullName: text("full_name").notNull(),
  githubUpdatedAt: timestamptz("github_updated_at").notNull(),
  liveId: bigint("live_id", { mode: "number" }).notNull(),
  pullRequestMoves: jsonb("pull_request_moves").notNull(),
});
