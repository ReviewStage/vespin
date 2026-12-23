import { SANDBOX_PROVIDER } from "@repo/wire";
import { sql } from "drizzle-orm";
import { check, text } from "drizzle-orm/pg-core";
import { literal, updatedAt } from "./_helpers.js";
import { organization } from "./auth.js";
import { work } from "./domains.js";

export const workspaceSandboxProvider = work.table(
  "workspace_sandbox_provider",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "workspace_sandbox_provider_cloud",
      sql`${table.provider} <> ${literal(SANDBOX_PROVIDER.HOST)}`,
    ),
  ],
);
