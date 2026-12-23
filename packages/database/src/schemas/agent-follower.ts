import { boolean, index, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { agents } from "./domains.js";

export const agentFollower = agents.table(
  "agent_follower",
  {
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    machines: boolean("machines").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.agentId, table.userId] }),
    index("agent_follower_user").on(table.userId),
  ],
);
