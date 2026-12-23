import { sql } from "drizzle-orm";
import { index, pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";

export const githubApprovalRequest = pgTable(
  "github_approval_request",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    requestedByUserId: text("requested_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    requestedAt: timestamptz("requested_at").notNull(),
  },
  (table) => [
    index("github_approval_request_requested_by_user_id")
      .on(table.requestedByUserId)
      .where(sql`${table.requestedByUserId} is not null`),
  ],
);
