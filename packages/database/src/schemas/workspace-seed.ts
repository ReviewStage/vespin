import { primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization } from "./auth.js";
import { runtime } from "./domains.js";

export const workspaceSeedTable = runtime.table(
  "workspace_seed",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    namespace: text("namespace").notNull().default(""),
    baseSnapshotId: text("base_snapshot_id").notNull(),
    snapshotId: text("snapshot_id").notNull(),
    builtAt: timestamptz("built_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.provider, table.namespace] })],
);
