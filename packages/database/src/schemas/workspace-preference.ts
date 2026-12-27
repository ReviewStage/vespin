import { sql } from "drizzle-orm";
import { boolean, index, pgTable, text } from "drizzle-orm/pg-core";
import { updatedAt } from "./_helpers.js";
import { organization, user } from "./auth.js";

export const workspacePreference = pgTable(
  "workspace_preference",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    pullRequestFooter: boolean("pull_request_footer").notNull().default(true),
    persistentReasoning: boolean("persistent_reasoning").notNull().default(false),
    changedBy: text("changed_by").references(() => user.id, { onDelete: "set null" }),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("workspace_preference_changed_by")
      .on(table.changedBy)
      .where(sql`${table.changedBy} is not null`),
  ],
);
