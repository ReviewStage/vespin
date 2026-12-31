import { SANDBOX_PROVIDER, SANDBOX_VCPU_SIZES, type SandboxVcpus } from "@repo/wire";
import { sql } from "drizzle-orm";
import { check, integer, pgTable, text } from "drizzle-orm/pg-core";
import { literal, updatedAt } from "./_helpers.js";
import { organization } from "./auth.js";

const SIZES = sql.raw(SANDBOX_VCPU_SIZES.join(", "));

export const workspaceSandboxSetting = pgTable(
  "workspace_sandbox_setting",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: text("provider"),
    vcpus: integer("vcpus").$type<SandboxVcpus>(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "workspace_sandbox_setting_provider_cloud",
      sql`${table.provider} <> ${literal(SANDBOX_PROVIDER.HOST)}`,
    ),
    check("workspace_sandbox_setting_vcpus", sql`${table.vcpus} in (${SIZES})`),
  ],
);
