import { sql } from "drizzle-orm";
import { index, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { comms } from "./domains.js";
import { pushDevice } from "./push-device.js";

export const liveActivity = comms.table(
  "live_activity",
  {
    pushDeviceId: uuid("push_device_id")
      .primaryKey()
      .references(() => pushDevice.id, { onDelete: "cascade" }),
    startToken: text("start_token"),
    activityToken: text("activity_token"),
    startedAt: timestamptz("started_at"),
    sentAt: timestamptz("sent_at"),
    sentState: text("sent_state"),
    sweptAt: timestamptz("swept_at"),
    refreshDueAt: timestamptz("refresh_due_at"),
    widgetSentAt: timestamptz("widget_sent_at"),
    widgetSentState: text("widget_sent_state"),
  },
  (table) => [
    index("live_activity_refresh_due_at_idx")
      .on(table.refreshDueAt)
      .where(sql`${table.refreshDueAt} is not null`),
    index("live_activity_started_unarmed_idx")
      .on(table.startedAt)
      .where(sql`${table.startedAt} is not null and ${table.refreshDueAt} is null`),
  ],
);
