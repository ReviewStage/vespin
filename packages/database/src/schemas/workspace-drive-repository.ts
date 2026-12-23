import { index, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization } from "./auth.js";
import { repositoryId } from "./github-repository.js";

export const workspaceDriveRepository = pgTable(
  "workspace_drive_repository",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    namespace: text("namespace").notNull().default(""),
    repository: text("repository").notNull(),
    repositoryId: repositoryId(),
    addedAt: timestamptz("added_at").notNull(),
    failure: text("failure"),
  },
  (table) => [
    primaryKey({
      columns: [table.organizationId, table.provider, table.namespace, table.repository],
    }),
    index("workspace_drive_repository_repository_id").on(table.repositoryId),
  ],
);
