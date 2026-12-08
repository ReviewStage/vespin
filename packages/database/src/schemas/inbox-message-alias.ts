import { pgTable, uuid } from "drizzle-orm/pg-core";

export const inboxMessageAlias = pgTable("inbox_message_alias", {
  twinId: uuid("twin_id").primaryKey(),
  messageId: uuid("message_id").notNull(),
});
