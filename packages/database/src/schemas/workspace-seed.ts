import { pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import type { SandboxProvider } from "./agent-session-sandbox.js";
import { organization } from "./auth.js";

export const workspaceSeedTable = pgTable("workspace_seed", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  provider: text("provider").$type<SandboxProvider>().notNull(),
  baseSnapshotId: text("base_snapshot_id").notNull(),
  snapshotId: text("snapshot_id").notNull(),
  builtAt: timestamptz("built_at").notNull(),
});
