import { FUNCTION_DURATION_LIMIT_SECONDS } from "@repo/features/function-duration-limit";
import { Duration } from "effect";

export const SLACK_INBOUND = {
  TOPIC: "slack-inbound",
  PATH: "/api/slack/inbound",
  MAX_DURATION_SECONDS: FUNCTION_DURATION_LIMIT_SECONDS,
  RETAINED: Duration.hours(1),
  FAILED_AGAIN: Duration.minutes(1),
  PUBLISH_WAIT: Duration.seconds(2),
} as const;
