import { index, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { organization } from "./auth.js";
import { runtime } from "./domains.js";

export const sandboxOwnerTable = runtime.table(
  "sandbox_owner",
  {
    sandboxName: text("sandbox_name").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id"),
    userId: text("user_id"),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [index("sandbox_owner_organization").on(table.organizationId)],
);
