import {
  CLOUD_SETUP_SCRIPT,
  type CloudSetupScript,
} from "@repo/features/workspace-sandbox-setup-wire";
import { integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { known, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization } from "./auth.js";

export const workspaceSandboxScriptRun = pgTable(
  "workspace_sandbox_script_run",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    script: text("script").$type<CloudSetupScript>().notNull(),
    repository: text("repository"),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    exitCode: integer("exit_code").notNull(),
    ranAt: timestamptz("ran_at").notNull(),
  },
  (table) => [
    unique("workspace_sandbox_script_run_organization_script_repository")
      .on(table.organizationId, table.script, table.repository)
      .nullsNotDistinct(),
    known(table.script, CLOUD_SETUP_SCRIPT),
  ],
);
