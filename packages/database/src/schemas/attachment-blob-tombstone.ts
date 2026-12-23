import { text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { media } from "./domains.js";

export const attachmentBlobTombstone = media.table("blob_tombstone", {
  key: text("key").primaryKey(),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
});
