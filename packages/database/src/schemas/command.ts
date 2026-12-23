import type { DeviceAgentObject, DeviceAgentRequestKind } from "@repo/features/device-agent-wire";
import {
  COMPUTER_RECORDING_BOUNDS,
  type MachineCommandKind,
  type MachineCommandResult,
} from "@repo/features/machine-command-wire";
import type { SandboxRequestKind } from "@repo/features/sandbox-request-wire";
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { bound, bytea, createdAt, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { device } from "./device.js";

export const COMMAND_FAMILY = {
  AGENT_REQUEST: "agent_request",
  SANDBOX_REQUEST: "sandbox_request",
  MACHINE_COMMAND: "machine_command",
} as const;

export type CommandFamily = (typeof COMMAND_FAMILY)[keyof typeof COMMAND_FAMILY];

export const command = pgTable(
  "command",
  {
    id: uuid("id").primaryKey(),
    family: text("family").$type<CommandFamily>().notNull(),
    kind: text("kind")
      .$type<DeviceAgentRequestKind | SandboxRequestKind | MachineCommandKind>()
      .notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id").references(() => device.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    sandboxName: text("sandbox_name"),
    args: jsonb("args").$type<DeviceAgentObject>(),
    sealedArgs: text("sealed_args"),
    command: text("command"),
    timeoutSeconds: integer("timeout_seconds"),
    result: jsonb("result").$type<MachineCommandResult>(),
    sealedOutcome: text("sealed_outcome"),
    bytes: bytea("bytes"),
    recording: bytea("recording"),
    createdAt: createdAt(),
    claimedAt: timestamptz("claimed_at"),
    settledAt: timestamptz("settled_at"),
  },
  (table) => [
    index("command_waiting")
      .on(table.deviceId, table.createdAt)
      .where(sql`${table.claimedAt} is null`),
    index("command_user_created").on(table.userId, table.createdAt),
    index("command_agent").on(table.agentId),
    check(
      "command_shape",
      sql`case ${table.family}
        when 'agent_request' then ${table.deviceId} is not null and ${table.agentId} is not null and ${table.args} is not null
        when 'sandbox_request' then ${table.deviceId} is not null and ${table.sandboxName} is not null and ${table.sealedArgs} is not null
        when 'machine_command' then ${table.timeoutSeconds} is not null and ${table.timeoutSeconds} > 0
        else false
      end`,
    ),
    check(
      "command_settled_claimed",
      sql`${table.settledAt} is null or ${table.claimedAt} is not null`,
    ),
    check(
      "command_recording_bound",
      sql`${table.recording} is null or octet_length(${table.recording}) <= ${bound(COMPUTER_RECORDING_BOUNDS.MAX_BYTES)}`,
    ),
  ],
);
