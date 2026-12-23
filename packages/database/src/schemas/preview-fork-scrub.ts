import { text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { ops } from "./domains.js";

export const previewForkScrubTable = ops.table("preview_fork_scrub", {
  databaseHost: text("database_host").primaryKey(),
  scrubbedAt: timestamptz("scrubbed_at").notNull().defaultNow(),
});
