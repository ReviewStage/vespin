import { DISPATCH_CLAIM } from "@repo/database/models/dispatch-claim";
import { DEVICE_LEASE } from "@repo/features/agent-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { Duration } from "effect";
import { MAINTENANCE_RECONCILE } from "../../maintenance/maintenance-bounds.js";

export const TURN_DELIVERY = {
  TOPIC: "agent-turns",
  PATH: "/api/agents/turns",
  MAX_DURATION_SECONDS: 300,
  RETENTION: Duration.millis(TURN_DEADLINE.PICKUP_MS),
  GUARD_AFTER: DISPATCH_CLAIM.EXPIRY,
  GATHER_FOR: Duration.seconds(30),
  BUSY_AGAIN: Duration.seconds(5),
  TAKE_GRACE: Duration.seconds(30),
  PUBLISH_WAIT: Duration.seconds(5),
  FAILED_AGAIN: Duration.seconds(15),
  LAUNCH_RETRIES_FOR: Duration.minutes(2),
  IMAGE_RETRIES_FOR: Duration.minutes(6),
  HOST_LAUNCH_RETRIES_FOR: Duration.sum(Duration.millis(DEVICE_LEASE.MS), Duration.minutes(1)),
  UNSENT_PICKUP_WITHIN: Duration.sum(
    Duration.millis(TURN_DEADLINE.PICKUP_MS),
    MAINTENANCE_RECONCILE.PERIOD,
  ),
  REPUBLISH_LIMIT: 1_000,
  REPUBLISH_CONCURRENCY: 10,
  WAITED_PICKUP_WITHIN: Duration.sum(
    Duration.millis(TURN_DEADLINE.PICKUP_MS),
    Duration.sum(MAINTENANCE_RECONCILE.PERIOD, MAINTENANCE_RECONCILE.TIMER_GRACE),
  ),
} as const;
