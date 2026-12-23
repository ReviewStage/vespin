import { MACHINE_USAGE_BOUNDS } from "@repo/features/machine-command-wire";
import { sql } from "drizzle-orm";
import { check, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { bound, timestamptz } from "./_helpers.js";
import { user } from "./auth.js";
import { device } from "./device.js";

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
