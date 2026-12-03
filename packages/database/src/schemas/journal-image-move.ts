import { index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";

export const JOURNAL_IMAGE_MOVE_FAILURE = {
  TOO_LARGE: "too-large",
  UNSUPPORTED: "unsupported",
} as const;

export type JournalImageMoveFailure =
  (typeof JOURNAL_IMAGE_MOVE_FAILURE)[keyof typeof JOURNAL_IMAGE_MOVE_FAILURE];

export interface JournalImageUpload {
  readonly id: string;
  readonly keys: readonly string[];
}

export const journalImageMove = pgTable("journal_image_move", {
  messageId: uuid("message_id").primaryKey(),
  failure: text("failure").$type<JournalImageMoveFailure>(),
  claimedUntil: timestamptz("claimed_until"),
  uploads: jsonb("uploads").$type<readonly JournalImageUpload[]>().notNull().default([]),
});

export const journalImageRewrite = pgTable(
  "journal_image_rewrite",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: uuid("message_id").notNull(),
    partIndex: integer("part_index").notNull(),
    attachmentId: uuid("attachment_id").notNull(),
    rewrittenAt: timestamptz("rewritten_at").notNull(),
  },
  (table) => [index("journal_image_rewrite_message").on(table.messageId)],
);
