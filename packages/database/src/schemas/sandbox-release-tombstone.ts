import { sql } from "drizzle-orm";
import { check, index, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { runtime } from "./domains.js";

export const sandboxReleaseTombstoneTable = runtime.table(
  "sandbox_release_tombstone",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull(),
    namespace: text("namespace").notNull().default(""),
    instanceId: text("instance_id"),
    snapshotId: text("snapshot_id"),
    sessionId: text("session_id"),
    dueAt: timestamptz("due_at").notNull().defaultNow(),
  },
  (table) => [
    index("sandbox_release_tombstone_due").on(table.namespace, table.provider, table.dueAt),
    check(
      "sandbox_release_tombstone_names_one",
      sql`${table.instanceId} is not null or ${table.snapshotId} is not null`,
    ),
  ],
);
