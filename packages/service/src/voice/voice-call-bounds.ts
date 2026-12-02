import { Duration } from "effect";

const FUNCTION_LIMIT = Duration.seconds(800);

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
