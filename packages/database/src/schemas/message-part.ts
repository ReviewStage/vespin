import type { StoredUIMessage } from "@repo/wire/ui-messages";
import { integer, jsonb, pgTable, primaryKey, uuid } from "drizzle-orm/pg-core";
import { messages } from "./storage.js";

export const messagePart = pgTable(
  "message_part",
  {
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    place: integer("place").notNull(),
    part: jsonb("part").$type<StoredUIMessage["parts"][number]>().notNull(),
  },
  (table) => [primaryKey({ name: "message_part_pkey", columns: [table.messageId, table.place] })],
);
