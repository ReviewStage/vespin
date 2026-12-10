import { FUNCTION_DURATION_LIMIT_SECONDS } from "@repo/features/function-duration-limit";
import { Duration } from "effect";

export const BASE_SNAPSHOT_BUILD = {
  TOPIC: "base-snapshot-builds",
  PATH: "/api/agents/base-snapshot-builds",
  MAX_DURATION_SECONDS: FUNCTION_DURATION_LIMIT_SECONDS,
  PROVISION_DEADLINE: Duration.minutes(10),
  STALE_AFTER: Duration.minutes(15),
  RETENTION: Duration.hours(1),
  FAILED_AGAIN: Duration.seconds(30),
  PUBLISH_WAIT: Duration.seconds(5),
  PUBLISH_RETRY: { TIMES: 2, SPACED: Duration.millis(500) },
} as const;
