import { pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization } from "./auth.js";

export const workspaceDriveRepository = pgTable(
  "workspace_drive_repository",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    addedAt: timestamptz("added_at").notNull(),
    failure: text("failure"),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.repository] })],
);
