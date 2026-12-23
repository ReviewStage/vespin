import { text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { runtime } from "./domains.js";

export const sessionClaimTable = runtime.table("session_claim", {
  sessionId: text("session_id").primaryKey(),
  holder: uuid("holder").notNull(),
  heldUntil: timestamptz("held_until").notNull(),
});
