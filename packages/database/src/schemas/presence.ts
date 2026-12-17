import { pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { user } from "./auth.js";

export const memberPresence = pgTable("member_presence", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  lastActiveAt: timestamptz("last_active_at"),
  lastMessagedAt: timestamptz("last_messaged_at"),
});
