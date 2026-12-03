import { pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization } from "./auth.js";

/**
 * workspace-drive-repository.ts -- the repositories a workspace's drive holds, and those its build could not copy.
 *
 * Each workspace's drive (`packages/service/src/agents/workspace-drive.ts`)
 * holds its repositories at `/workspace/<owner>/<name>`. A row names one of
 * them, lower-cased as the drive's folder is, and when a build last
 * recorded it: landed on the drive where `failure` is null, and not on it,
 * with git's or the build's own words for why, where it is not. The row
 * leaves with its workspace.
 */
export const workspaceDriveRepository = pgTable(
  "workspace_drive_repository",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Lower-cased `owner/name`, e.g. `"acme/relay"`. */
    repository: text("repository").notNull(),
    /** When a build last recorded the repository, landed or failed. */
    addedAt: timestamptz("added_at").notNull(),
    /** Why the build could not copy the repository, as git or the build said it; null where it landed. */
    failure: text("failure"),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.repository] })],
);
