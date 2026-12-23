import { text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { user } from "./auth.js";
import { comms } from "./domains.js";

export const memberPresence = comms.table("presence", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  lastActiveAt: timestamptz("last_active_at"),
  lastMessagedAt: timestamptz("last_messaged_at"),
});
