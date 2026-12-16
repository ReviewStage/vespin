import { WORKSPACE_RULE_STATE, type WorkspaceRuleState } from "@repo/features/workspace-rule-wire";
import { sql } from "drizzle-orm";
import { check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";
import { task } from "./task.js";

export const workspaceRule = pgTable(
  "workspace_rule",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    state: text("state").$type<WorkspaceRuleState>().notNull(),
    addedByUserId: text("added_by_user_id").references(() => user.id, { onDelete: "set null" }),
    pinnedAt: timestamptz("pinned_at"),
    editedByUserId: text("edited_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    editedAt: timestamptz("edited_at"),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "set null" }),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (table) => [
    check(
      "workspace_rule_state",
      sql`${table.state} in (${literal(WORKSPACE_RULE_STATE.PINNED)}, ${literal(WORKSPACE_RULE_STATE.PROPOSED)})`,
    ),
    check(
      "workspace_rule_pinned_at",
      sql`(${table.state} = ${literal(WORKSPACE_RULE_STATE.PINNED)}) = (${table.pinnedAt} is not null)`,
    ),
    index("workspace_rule_organization_state").on(
      table.organizationId,
      table.state,
      table.pinnedAt,
    ),
    index("workspace_rule_agent").on(table.agentId).where(sql`${table.agentId} is not null`),
    index("workspace_rule_task").on(table.taskId).where(sql`${table.taskId} is not null`),
  ],
);
