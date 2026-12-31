import type { DeviceAgentObject, DeviceAgentRequestKind } from "@repo/features/device-agent-wire";
import type { MachineCommandKind, MachineCommandResult } from "@repo/features/machine-command-wire";
import type { SandboxRequestKind } from "@repo/features/sandbox-request-wire";
import { sql } from "drizzle-orm";
import { bigint, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";
import { device } from "./device.js";
import { sandboxTable } from "./sandbox.js";

export const COMMAND_FAMILY = {
  AGENT_REQUEST: "agent_request",
  SANDBOX_REQUEST: "sandbox_request",
  MACHINE_COMMAND: "machine_command",
} as const;

export type CommandFamily = (typeof COMMAND_FAMILY)[keyof typeof COMMAND_FAMILY];

export const commandTable = pgTable(
  "command",
  {
    id: uuid("id").primaryKey(),
    family: text("family").$type<CommandFamily>().notNull(),
    kind: text("kind")
      .$type<DeviceAgentRequestKind | SandboxRequestKind | MachineCommandKind>()
      .notNull(),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id").references(() => device.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    sandboxId: uuid("sandbox_id").references(() => sandboxTable.id, { onDelete: "set null" }),
    sandboxName: text("sandbox_name"),
    args: jsonb("args").$type<DeviceAgentObject>(),
    sealedArgs: text("sealed_args"),
    command: text("command"),
    timeoutSeconds: integer("timeout_seconds"),
    result: jsonb("result").$type<MachineCommandResult>(),
    sealedOutcome: text("sealed_outcome"),
    blobKey: text("blob_key"),
    blobBytes: bigint("blob_bytes", { mode: "number" }),
    createdAt: createdAt(),
    claimedAt: timestamptz("claimed_at"),
    settledAt: timestamptz("settled_at"),
  },
  (table) => [
    index("command_device_created").on(table.deviceId, table.createdAt),
    index("command_user_created").on(table.userId, table.createdAt),
    index("command_organization")
      .on(table.organizationId)
      .where(sql`${table.organizationId} is not null`),
    index("command_agent").on(table.agentId).where(sql`${table.agentId} is not null`),
    index("command_sandbox").on(table.sandboxId).where(sql`${table.sandboxId} is not null`),
  ],
);
