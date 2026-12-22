import type {
  DeviceArch,
  DeviceCapability,
  DevicePlatform,
  DeviceSetup,
  DeviceVmsUnavailable,
  HostUpdate,
} from "@repo/features/device-agent-wire";
import type { AllowedAppLook, MachineCommandMode } from "@repo/features/machine-command-wire";
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { organization, user } from "./auth.js";

export const device = pgTable(
  "device",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    platform: text("platform").$type<DevicePlatform>().notNull(),
    arch: text("arch").$type<DeviceArch>().notNull(),
    machineId: text("machine_id"),
    model: text("model"),
    home: text("home"),
    agentsFolder: text("agents_folder"),
    tempFolder: text("temp_folder"),
    attachmentsFolder: text("attachments_folder"),
    claudeExecutable: text("claude_executable"),
    codexExecutable: text("codex_executable"),
    cursorSdk: text("cursor_sdk"),
    agyExecutable: text("agy_executable"),
    capabilities: text("capabilities").$type<DeviceCapability>().array().notNull().default([]),
    setup: text("setup").$type<DeviceSetup>(),
    setupFailure: text("setup_failure"),
    vmsUnavailable: text("vms_unavailable").$type<DeviceVmsUnavailable>(),
    updatePhase: text("update_phase").$type<HostUpdate>(),
    updateFailure: text("update_failure"),
    commandMode: text("command_mode").$type<MachineCommandMode>(),
    alwaysAllowedApps: jsonb("always_allowed_apps").$type<readonly string[]>(),
    computerUse: boolean("computer_use"),
    isDefault: boolean("is_default").notNull().default(false),
    agentsPausedAt: timestamptz("agents_paused_at"),
    commandsAwayAt: timestamptz("commands_away_at"),
    allowedAppLooks: jsonb("allowed_app_looks").$type<readonly AllowedAppLook[]>(),
    secretHash: text("secret_hash"),
    version: text("version"),
    removedAt: timestamptz("removed_at"),
    createdAt: createdAt(),
    lastSeenAt: timestamptz("last_seen_at").notNull(),
    awayAt: timestamptz("away_at"),
  },
  (table) => [
    index("device_user_seen").on(table.userId, table.lastSeenAt),
    uniqueIndex("device_secret_hash")
      .on(table.secretHash)
      .where(sql`${table.secretHash} is not null`),
    uniqueIndex("device_user_default").on(table.userId).where(sql`${table.isDefault}`),
  ],
);

export const deviceWorkspaceShare = pgTable(
  "device_workspace_share",
  {
    deviceId: uuid("device_id")
      .notNull()
      .references(() => device.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    sharedBy: text("shared_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.organizationId] }),
    index("device_workspace_share_workspace").on(table.organizationId),
  ],
);
