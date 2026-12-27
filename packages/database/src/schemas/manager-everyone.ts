import { pgTable, uuid } from "drizzle-orm/pg-core";
import { agentTable } from "./agent.js";

export const managerEveryone = pgTable("manager_everyone", {
  agentId: uuid("agent_id")
    .primaryKey()
    .references(() => agentTable.id, { onDelete: "cascade" }),
});
