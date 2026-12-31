import { sql } from "drizzle-orm";
import { index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";
import { device } from "./device.js";

export const sandboxTable = pgTable(
  "sandbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: text("provider"),
    providerRef: text("provider_ref").notNull().unique("sandbox_provider_ref"),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    deviceId: uuid("device_id").references(() => device.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [
    index("sandbox_organization").on(table.organizationId),
    index("sandbox_user").on(table.userId).where(sql`${table.userId} is not null`),
    index("sandbox_agent").on(table.agentId).where(sql`${table.agentId} is not null`),
    index("sandbox_device").on(table.deviceId).where(sql`${table.deviceId} is not null`),
  ],
);
