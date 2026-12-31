import type { DeviceArch } from "@repo/features/device-agent-wire";
import { index, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";
import { device } from "./device.js";
import { sandboxTable } from "./sandbox.js";

export const HOST_SANDBOX_KIND = {
  AGENT: "agent",
  WORKSPACE_SOURCE: "workspace-source",
} as const;

export type HostSandboxKind = (typeof HOST_SANDBOX_KIND)[keyof typeof HOST_SANDBOX_KIND];

export const HOST_SANDBOX_STATE = {
  CREATING: "creating",
  RUNNING: "running",
  STOPPED: "stopped",
  DELETED: "deleted",
} as const;

export type HostSandboxState = (typeof HOST_SANDBOX_STATE)[keyof typeof HOST_SANDBOX_STATE];

export const hostSandboxTable = pgTable(
  "host_sandbox",
  {
    name: text("name").primaryKey(),
    sandboxId: uuid("sandbox_id")
      .notNull()
      .references(() => sandboxTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => device.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind").$type<HostSandboxKind>().notNull(),
    tags: jsonb("tags").$type<Readonly<Record<string, string>>>().notNull().default({}),
    imageDigest: text("image_digest").notNull(),
    arch: text("arch").$type<DeviceArch>().notNull(),
    desiredState: text("desired_state").$type<HostSandboxState>().notNull(),
    lastUsedAt: timestamptz("last_used_at").notNull(),
    startedAt: timestamptz("started_at").notNull(),
    session: text("session"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("host_sandbox_sandbox").on(table.sandboxId),
    index("host_sandbox_user").on(table.userId),
    index("host_sandbox_device").on(table.deviceId),
    index("host_sandbox_organization").on(table.organizationId),
    index("host_sandbox_tags").using("gin", table.tags),
  ],
);
