import { sql } from "drizzle-orm";
import { text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";
import { work } from "./domains.js";

export const workspaceUncheckedAppRepository = work.table(
  "workspace_unchecked_app_repository",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    uncheckedByUserId: text("unchecked_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    uncheckedAt: timestamptz("unchecked_at").notNull(),
  },
  (table) => [
    uniqueIndex("workspace_unchecked_app_repository_organization_repository").on(
      table.organizationId,
      sql`lower(${table.repository})`,
    ),
  ],
);
