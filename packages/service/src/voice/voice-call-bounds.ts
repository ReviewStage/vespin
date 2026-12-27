import { FUNCTION_DURATION_LIMIT_SECONDS } from "@repo/features/function-duration-limit";
import { Duration } from "effect";

const FUNCTION_LIMIT = Duration.seconds(FUNCTION_DURATION_LIMIT_SECONDS);

const HAND_OVER_AHEAD = Duration.seconds(90);

const LET_GO_AHEAD = Duration.seconds(10);

export const VOICE_CALL_LEASE = {
  TOPIC: "voice-calls",
  PATH: "/api/voice/leases",
  MAX_DURATION_SECONDS: Duration.toSeconds(FUNCTION_LIMIT),
  HAND_OVER_AFTER: Duration.subtract(FUNCTION_LIMIT, HAND_OVER_AHEAD),
  LET_GO_AFTER: Duration.subtract(FUNCTION_LIMIT, LET_GO_AHEAD),
  PUBLISH_WAIT: Duration.seconds(5),
  CLOSE_WAIT: Duration.seconds(10),
  FAILED_AGAIN: Duration.seconds(1),
  UNAVAILABLE_DELIVERIES: 60,
} as const;

export const VOICE_CALL_LIMIT = {
  IDLE: Duration.minutes(5),
  LONGEST: Duration.minutes(60),
  WARN_AHEAD: Duration.minutes(2),
  WARNING:
    "This call ends automatically in two minutes. Tell the caller so now, in one short sentence.",
} as const;
