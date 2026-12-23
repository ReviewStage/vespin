import { integer, text } from "drizzle-orm/pg-core";
import { timestamptz, updatedAt } from "./_helpers.js";
import { integrations } from "./domains.js";

export const githubRateHold = integrations.table("github_rate_hold", {
  identity: text("identity").primaryKey(),
  heldUntil: timestamptz("held_until").notNull(),
  strikes: integer("strikes").notNull(),
  updatedAt: updatedAt(),
});
