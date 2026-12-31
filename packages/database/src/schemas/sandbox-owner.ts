import { sql } from "drizzle-orm";
import { index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";
import { sandboxTable } from "./sandbox.js";

export const sandboxOwnerTable = pgTable(
  "sandbox_owner",
  {
    sandboxName: text("sandbox_name").primaryKey(),
    sandboxId: uuid("sandbox_id").references(() => sandboxTable.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("sandbox_owner_sandbox").on(table.sandboxId),
    index("sandbox_owner_organization").on(table.organizationId),
    index("sandbox_owner_agent").on(table.agentId).where(sql`${table.agentId} is not null`),
    index("sandbox_owner_user").on(table.userId).where(sql`${table.userId} is not null`),
  ],
);
