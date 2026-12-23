import { SANDBOX_VCPU_SIZES, type SandboxVcpus } from "@repo/wire";
import { sql } from "drizzle-orm";
import { boolean, check, integer, pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz, updatedAt } from "./_helpers.js";
import { organization, user } from "./auth.js";

const SIZES = sql.raw(SANDBOX_VCPU_SIZES.join(", "));

export const workspacePreference = pgTable(
  "workspace_preference",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    pullRequestFooter: boolean("pull_request_footer").notNull().default(true),
    persistentReasoning: boolean("persistent_reasoning").notNull().default(false),
    sandboxVcpus: integer("sandbox_vcpus").$type<SandboxVcpus>(),
    installScript: text("install_script"),
    installScriptSavedAt: timestamptz("install_script_saved_at"),
    changedBy: text("changed_by").references(() => user.id, { onDelete: "set null" }),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("workspace_preference_sandbox_vcpus", sql`${table.sandboxVcpus} in (${SIZES})`),
  ],
);
