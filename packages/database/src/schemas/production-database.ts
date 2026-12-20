import { pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";

export const productionDatabaseTable = pgTable("production_database", {
  databaseHost: text("database_host").primaryKey(),
  recordedAt: timestamptz("recorded_at").notNull().defaultNow(),
});
