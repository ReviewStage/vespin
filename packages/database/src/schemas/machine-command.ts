import {
  COMPUTER_RECORDING_BOUNDS,
  MACHINE_COMMAND_KIND,
  MACHINE_USAGE_BOUNDS,
  type MachineCommandKind,
  type MachineCommandResult,
} from "@repo/features/machine-command-wire";
import { sql } from "drizzle-orm";
import { bigint, check, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { bound, bytea, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { device } from "./device.js";

export const machineCommand = pgTable(
  "machine_command",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id").references(() => device.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    kind: text("kind").$type<MachineCommandKind>().notNull().default(MACHINE_COMMAND_KIND.SHELL),
    command: text("command"),
    timeoutSeconds: integer("timeout_seconds").notNull(),
    queuedAt: timestamptz("queued_at").notNull(),
    claimedAt: timestamptz("claimed_at"),
    result: jsonb("result").$type<MachineCommandResult>(),
    recording: bytea("recording"),
    recordingBlobKey: text("recording_blob_key"),
    recordingBytes: bigint("recording_bytes", { mode: "number" }),
  },
  (table) => [
    index("machine_command_waiting").on(table.userId, table.claimedAt),
    check(
      "machine_command_recording_bound",
      sql`${table.recording} is null or octet_length(${table.recording}) <= ${bound(COMPUTER_RECORDING_BOUNDS.MAX_BYTES)}`,
    ),
    check(
      "machine_command_recording_blob",
      sql`(${table.recordingBlobKey} is null) = (${table.recordingBytes} is null)`,
    ),
  ],
);

export const machineCommandListener = pgTable("machine_command_listener", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  seenAt: timestamptz("seen_at").notNull(),
});

export const machineCommandDeviceListener = pgTable(
  "machine_command_device_listener",
  {
    deviceId: uuid("device_id")
      .primaryKey()
      .references(() => device.id, { onDelete: "cascade" }),
    seenAt: timestamptz("seen_at").notNull(),
    cpuPercent: integer("cpu_percent"),
    memoryPercent: integer("memory_percent"),
  },
  (table) => [
    check(
      "machine_command_device_listener_usage_bound",
      sql`(${table.cpuPercent} is null and ${table.memoryPercent} is null) or (${table.cpuPercent} is not null and ${table.memoryPercent} is not null and ${table.cpuPercent} between ${bound(MACHINE_USAGE_BOUNDS.MIN_PERCENT)} and ${bound(MACHINE_USAGE_BOUNDS.MAX_PERCENT)} and ${table.memoryPercent} between ${bound(MACHINE_USAGE_BOUNDS.MIN_PERCENT)} and ${bound(MACHINE_USAGE_BOUNDS.MAX_PERCENT)})`,
    ),
  ],
);
