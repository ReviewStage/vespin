import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
import { SANDBOX_VCPU_SIZES, type SandboxVcpus } from "@repo/wire";
import { sql } from "drizzle-orm";
import { check, integer, text } from "drizzle-orm/pg-core";
import { updatedAt } from "./_helpers.js";
import { organization } from "./auth.js";
import { work } from "./domains.js";

const SIZES = sql.raw(SANDBOX_VCPU_SIZES.join(", "));

export const workspaceSandboxSize = work.table(
  "workspace_sandbox_size",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    vcpus: integer("vcpus").$type<SandboxVcpus>().notNull().default(SANDBOX_SIZE.VCPUS),
    updatedAt: updatedAt(),
  },
  (table) => [check("workspace_sandbox_size_vcpus", sql`${table.vcpus} in (${SIZES})`)],
);
