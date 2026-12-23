import type { CloudSetupScript } from "@repo/features/workspace-sandbox-setup-wire";
import { index, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization } from "./auth.js";
import { repositoryId } from "./github-repository.js";

export const workspaceSandboxScriptRun = pgTable(
  "workspace_sandbox_script_run",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    script: text("script").$type<CloudSetupScript>().notNull(),
    repository: text("repository"),
    repositoryId: repositoryId(),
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
    index("workspace_sandbox_script_run_repository_id").on(table.repositoryId),
  ],
);
