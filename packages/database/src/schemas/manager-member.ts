import { sql } from "drizzle-orm";
import { index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { MANAGER_MEMBER_ROLE, type ManagerMemberRole } from "../storage-vocabulary.js";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";

export const managerMember = pgTable(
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
    index("manager_member_added_by").on(table.addedBy).where(sql`${table.addedBy} is not null`),
  ],
);
