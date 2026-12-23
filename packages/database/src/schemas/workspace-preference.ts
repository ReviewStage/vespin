import { boolean, text } from "drizzle-orm/pg-core";
import { updatedAt } from "./_helpers.js";
import { organization, user } from "./auth.js";
import { iam } from "./domains.js";

export const workspacePreference = iam.table("workspace_preference", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  pullRequestFooter: boolean("pull_request_footer").notNull().default(true),
  persistentReasoning: boolean("persistent_reasoning").notNull().default(false),
  changedBy: text("changed_by").references(() => user.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});
