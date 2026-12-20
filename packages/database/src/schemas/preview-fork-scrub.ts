import { pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";

export const previewForkScrubTable = pgTable("preview_fork_scrub", {
  databaseHost: text("database_host").primaryKey(),
  scrubbedAt: timestamptz("scrubbed_at").notNull().defaultNow(),
});
