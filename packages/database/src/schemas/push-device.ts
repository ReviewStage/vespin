import {
  PUSH_NOTIFY,
  type PushEnvironment,
  type PushNotify,
} from "@repo/features/push-device-wire";
import { index, integer, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { user } from "./auth.js";

export const pushDevice = pgTable(
  "push_device",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    environment: text("environment").$type<PushEnvironment>().notNull(),
    bundleId: text("bundle_id").notNull(),
    createdAt: createdAt(),
    lastSeenAt: timestamptz("last_seen_at").notNull(),
    apiVersion: integer("api_version"),
    notify: text("notify").$type<PushNotify>().notNull().default(PUSH_NOTIFY.AWAY),
    lastDeliveredAt: timestamptz("last_delivered_at"),
    failingSince: timestamptz("failing_since"),
    failureReason: text("failure_reason"),
    liveActivityStartToken: text("live_activity_start_token"),
    liveActivityToken: text("live_activity_token"),
  },
  (table) => [
    uniqueIndex("push_device_environment_token").on(table.environment, table.token),
    index("push_device_user").on(table.userId),
  ],
);
