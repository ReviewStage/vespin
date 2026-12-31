import { pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";

export const agentWorkingBoard = pgTable("agent_working_board", {
  agentId: uuid("agent_id")
    .primaryKey()
    .references(() => agentTable.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  updatedAt: timestamptz("updated_at").notNull(),
});
