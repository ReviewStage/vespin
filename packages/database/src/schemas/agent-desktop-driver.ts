import { index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { user } from "./auth.js";
import { conversations } from "./storage.js";

export const agentDesktopDriver = pgTable(
  "agent_desktop_driver",
  {
    conversationId: uuid("conversation_id")
      .primaryKey()
      .references(() => conversations.id, { onDelete: "cascade" }),
    driverUserId: text("driver_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    heldUntil: timestamptz("held_until").notNull(),
  },
  (table) => [index("agent_desktop_driver_driver_user_id").on(table.driverUserId)],
);
