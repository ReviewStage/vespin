import { sql } from "drizzle-orm";
import { pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";

/**
 * workspace-unchecked-app-repository.ts -- the repositories a workspace's GitHub App installation reaches that a member unchecked, so the workspace no longer reaches them through the App.
 *
 * Every repository the installation reaches stands checked until a member
 * unchecks it here, so a workspace with no row reaches exactly what its
 * installation covers. The row names the repository as it was unchecked,
 * who unchecked it, and when; checking it again deletes the row. It leaves
 * with its workspace, and outlives the account that unchecked it, its
 * author then unnamed, since the choice is the workspace's.
 */
export const workspaceUncheckedAppRepository = pgTable(
  "workspace_unchecked_app_repository",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** `owner/name` as it was unchecked, e.g. `"acme/relay"`. */
    repository: text("repository").notNull(),
    uncheckedByUserId: text("unchecked_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    uncheckedAt: timestamptz("unchecked_at").notNull(),
  },
  (table) => [
    // One row per repository however its name is cased, since GitHub's names ignore case.
    uniqueIndex("workspace_unchecked_app_repository_organization_repository").on(
      table.organizationId,
      sql`lower(${table.repository})`,
    ),
  ],
);
