import { index, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { MANAGER_MEMBER_ROLE, type ManagerMemberRole } from "../storage-vocabulary.js";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { agents } from "./domains.js";

export const managerMember = agents.table(
  "manager_member",
  {
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").$type<ManagerMemberRole>().notNull().default(MANAGER_MEMBER_ROLE.MEMBER),
    addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
    addedAt: timestamptz("added_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.agentId, table.userId] }),
    index("manager_member_user").on(table.userId, table.agentId),
  ],
);
