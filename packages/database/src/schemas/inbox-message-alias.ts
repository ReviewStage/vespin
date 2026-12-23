import { index, pgTable, uuid } from "drizzle-orm/pg-core";
import { inboxMessage } from "./inbox-message.js";

export const inboxMessageAlias = pgTable(
  "inbox_message_alias",
  {
    twinId: uuid("twin_id").primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => inboxMessage.id, { onDelete: "cascade" }),
  },
  (table) => [index("inbox_message_alias_message").on(table.messageId)],
);
