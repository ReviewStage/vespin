import { pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";

export const sandboxPoolTable = pgTable("sandbox_pool", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: text("provider").notNull(),
  namespace: text("namespace").notNull(),
  snapshotId: text("snapshot_id").notNull(),
  sandboxName: text("sandbox_name"),
  createdAt: createdAt(),
});
