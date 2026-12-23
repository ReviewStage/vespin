import { index, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { comms } from "./domains.js";
import { inboxMessage } from "./inbox-message.js";

export const inboxMessageVersion = comms.table(
  "inbox_message_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => inboxMessage.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    writtenAt: timestamptz("written_at").notNull(),
    replacedAt: timestamptz("replaced_at").notNull(),
  },
  (table) => [index("inbox_message_version_message").on(table.messageId, table.replacedAt)],
);
