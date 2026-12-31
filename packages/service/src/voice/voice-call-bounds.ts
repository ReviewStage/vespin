import { Duration } from "effect";

const MAX_DURATION_SECONDS = 1_800;

const FUNCTION_LIMIT = Duration.seconds(MAX_DURATION_SECONDS);

const OPEN_AND_CLOSE_WITHIN = Duration.seconds(50);

export const VOICE_CALL_FUNCTION = {
  ROUTE_PATH: "/api/voice/session",
  MAX_DURATION_SECONDS,
} as const;

export const VOICE_CALL_LIMIT = {
  FUNCTION: FUNCTION_LIMIT,
  IDLE: Duration.minutes(5),
  LONGEST: Duration.subtract(FUNCTION_LIMIT, OPEN_AND_CLOSE_WITHIN),
  WARN_AHEAD: Duration.minutes(2),
  WARNING:
    "This call ends automatically in two minutes. Tell the caller so now, in one short sentence.",
  CLOSE_WAIT: Duration.seconds(10),
  CLOSE_WITHIN: Duration.seconds(30),
  DRAIN_WAIT: Duration.seconds(10),
} as const;

export const SIDEBAND_REATTACH = {
  AGAIN: Duration.seconds(1),
  TIMES: 60,
} as const;
