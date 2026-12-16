import type {
  GraduatedWorkspaceExperiment,
  RetiredWorkspaceExperiment,
  WorkspaceExperiment,
} from "@repo/settings";
import { boolean, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";

export const workspaceExperiment = pgTable(
  "workspace_experiment",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    experiment: text("experiment")
      .$type<WorkspaceExperiment | GraduatedWorkspaceExperiment | RetiredWorkspaceExperiment>()
      .notNull(),
    on: boolean("on").notNull(),
    changedBy: text("changed_by").references(() => user.id, { onDelete: "set null" }),
    changedAt: timestamptz("changed_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.experiment] })],
);
