import type { RecordingComparisonWire, RecordingMark } from "@repo/features/recording-wire";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";
import { attachment } from "./attachment.js";
import { inboxMessage } from "./inbox-message.js";

export const messageAttachment = pgTable(
  "message_attachment",
  {
    inboxMessageId: uuid("inbox_message_id")
      .notNull()
      .references(() => inboxMessage.id, { onDelete: "cascade" }),
    position: smallint("position").notNull(),
    attachmentId: uuid("attachment_id").references(() => attachment.id, { onDelete: "cascade" }),
    url: text("url"),
    mediaType: text("media_type"),
    name: text("name"),
    caption: text("caption"),
    textOffset: integer("text_offset"),
    marks: jsonb("marks").$type<readonly RecordingMark[]>(),
    comparison: jsonb("comparison").$type<RecordingComparisonWire>(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      name: "message_attachment_pkey",
      columns: [table.inboxMessageId, table.position],
    }),
    index("message_attachment_attachment")
      .on(table.attachmentId)
      .where(sql`${table.attachmentId} is not null`),
    check("message_attachment_position", sql`${table.position} >= 0`),
    check(
      "message_attachment_one_source",
      sql`num_nonnulls(${table.attachmentId}, ${table.url}) = 1`,
    ),
    check(
      "message_attachment_url_fields",
      sql`${table.url} is null or (${table.name} is not null and ${table.mediaType} is not null)`,
    ),
    check(
      "message_attachment_kept_fields",
      sql`${table.attachmentId} is null or ${table.mediaType} is null`,
    ),
  ],
);
