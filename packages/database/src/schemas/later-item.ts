import { sql } from "drizzle-orm";
import { check, index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { LATER_SUBJECT, type LaterSubjectKind } from "../later-vocabulary.js";
import { literal, timestamptz } from "./_helpers.js";
import { user } from "./auth.js";
import { inboxMessage } from "./inbox-message.js";

export const laterItem = pgTable(
  "later_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    subjectKind: text("subject_kind").$type<LaterSubjectKind>().notNull(),
    messageId: uuid("message_id").references(() => inboxMessage.id, { onDelete: "cascade" }),
    savedAt: timestamptz("saved_at").notNull(),
    remindAt: timestamptz("remind_at"),
    completedAt: timestamptz("completed_at"),
    notifiedAt: timestamptz("notified_at"),
  },
  (table) => [
    check("later_item_kind", sql`${table.subjectKind} in (${literal(LATER_SUBJECT.MESSAGE)})`),
    check(
      "later_item_subject",
      sql`num_nonnulls(${table.messageId}) = 1 and (${table.subjectKind} = ${literal(LATER_SUBJECT.MESSAGE)}) = (${table.messageId} is not null)`,
    ),
    check(
      "later_item_notified_reminds",
      sql`${table.notifiedAt} is null or ${table.remindAt} is not null`,
    ),
    uniqueIndex("later_item_message")
      .on(table.messageId, table.userId)
      .where(sql`${table.messageId} is not null`),
    index("later_item_user").on(table.userId),
    index("later_item_due")
      .on(table.remindAt)
      .where(
        sql`${table.remindAt} is not null and ${table.completedAt} is null and ${table.notifiedAt} is null`,
      ),
  ],
);
