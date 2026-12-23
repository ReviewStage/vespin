import { sql } from "drizzle-orm";
import { index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";

export const workspaceUncheckedAppRepository = pgTable(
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
    index("workspace_unchecked_app_repository_unchecked_by_user_id")
      .on(table.uncheckedByUserId)
      .where(sql`${table.uncheckedByUserId} is not null`),
  ],
);
