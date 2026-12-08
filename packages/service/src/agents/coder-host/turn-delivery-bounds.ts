import { DEVICE_LEASE } from "@repo/features/agent-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { Duration } from "effect";

export const TURN_DELIVERY = {
  TOPIC: "agent-turns",
  PATH: "/api/agents/turns",
  MAX_DURATION_SECONDS: 300,
  RETENTION: Duration.millis(TURN_DEADLINE.PICKUP_MS),
  BUSY_AGAIN: Duration.seconds(5),
  TAKE_GRACE: Duration.seconds(30),
  PUBLISH_WAIT: Duration.seconds(5),
  FAILED_AGAIN: Duration.seconds(15),
  LAUNCH_RETRIES_FOR: Duration.minutes(2),
  HOST_LAUNCH_RETRIES_FOR: Duration.sum(Duration.millis(DEVICE_LEASE.MS), Duration.minutes(1)),
  REPUBLISH_AFTER: Duration.minutes(1),
  REPUBLISH_LIMIT: 100,
  REPUBLISH_CONCURRENCY: 10,
} as const;
