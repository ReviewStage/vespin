import { pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";

export const attachmentBlobTombstone = pgTable("attachment_blob_tombstone", {
  key: text("key").primaryKey(),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
});
