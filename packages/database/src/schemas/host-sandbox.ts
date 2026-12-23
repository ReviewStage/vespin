import { DEVICE_ARCH, type DeviceArch } from "@repo/features/device-agent-wire";
import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, known, timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";
import { device } from "./device.js";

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
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => device.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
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
    index("host_sandbox_user").on(table.userId),
    index("host_sandbox_device").on(table.deviceId),
    index("host_sandbox_organization").on(table.organizationId),
    index("host_sandbox_tags").using("gin", table.tags),
    known(table.kind, HOST_SANDBOX_KIND),
    known(table.arch, DEVICE_ARCH),
    known(table.desiredState, HOST_SANDBOX_STATE),
  ],
);
