import { pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";

export const sessionClaimTable = pgTable("session_claim", {
  sessionId: text("session_id").primaryKey(),
  holder: uuid("holder").notNull(),
  heldUntil: timestamptz("held_until").notNull(),
});
