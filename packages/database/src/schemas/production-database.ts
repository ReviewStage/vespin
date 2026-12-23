import { text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { ops } from "./domains.js";

export const productionDatabaseTable = ops.table("production_database", {
  databaseHost: text("database_host").primaryKey(),
  recordedAt: timestamptz("recorded_at").notNull().defaultNow(),
});
