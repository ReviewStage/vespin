import { uuid } from "drizzle-orm/pg-core";
import { comms } from "./domains.js";

export const inboxMessageAlias = comms.table("inbox_message_alias", {
  twinId: uuid("twin_id").primaryKey(),
  messageId: uuid("message_id").notNull(),
});
