import { Duration } from "effect";

export const SANDBOX_RELEASE = {
  TOPIC: "agent-sandbox-releases",
  PATH: "/api/agents/sandbox-releases",
  MAX_DURATION_SECONDS: 60,
  UNUSED_FOR: Duration.days(7),
  SAVED_FOR: Duration.days(30),
  ARCHIVED_FOR: Duration.hours(1),
  SWEEP_LIMIT: 50,
  RETENTION: Duration.hours(1),
  FAILED_AGAIN: Duration.minutes(1),
  DELETE_TIMEOUT: Duration.seconds(30),
  RECORD_TIMEOUT: Duration.seconds(10),
  PUBLISH_WAIT: Duration.seconds(5),
  PUBLISH_CONCURRENCY: 10,
  DELETED_RETRY: Duration.minutes(10),
  DELETED_CONCURRENCY: 5,
  DELETED_BUDGET: Duration.seconds(60),
} as const;
