import { sql } from "drizzle-orm";
import { bigint, check, index, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz, updatedAt } from "./_helpers.js";
import { organization, user } from "./auth.js";
import { githubRepository } from "./github-repository.js";

export const workspaceRepository = pgTable(
  "workspace_repository",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    githubRepositoryId: bigint("github_repository_id", { mode: "number" })
      .notNull()
      .references(() => githubRepository.id, { onDelete: "restrict" }),
    tokenAddedByUserId: text("token_added_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    tokenAddedAt: timestamptz("token_added_at"),
    appCheckedByUserId: text("app_checked_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    appCheckedAt: timestamptz("app_checked_at"),
    appUncheckedAt: timestamptz("app_unchecked_at"),
    setupScript: text("setup_script"),
    setupUpdatedAt: timestamptz("setup_updated_at"),
    archiveScript: text("archive_script"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique("workspace_repository_organization_github_repository").on(
      table.organizationId,
      table.githubRepositoryId,
    ),
    index("workspace_repository_github_repository").on(table.githubRepositoryId),
    index("workspace_repository_token_added_by").on(table.tokenAddedByUserId),
    index("workspace_repository_organization_token")
      .on(table.organizationId)
      .where(sql`${table.tokenAddedAt} is not null`),
    index("workspace_repository_app_checked_by").on(table.appCheckedByUserId),
    check(
      "workspace_repository_token_added",
      sql`${table.tokenAddedByUserId} is null or ${table.tokenAddedAt} is not null`,
    ),
    check(
      "workspace_repository_app_checked",
      sql`${table.appCheckedByUserId} is null or ${table.appCheckedAt} is not null`,
    ),
  ],
);
