import type {
  GraduatedWorkspaceExperiment,
  RetiredWorkspaceExperiment,
  WorkspaceExperiment,
} from "@repo/settings";
import { boolean, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";
import { iam } from "./domains.js";

export const workspaceExperiment = iam.table(
  "experiment",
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
