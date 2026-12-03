import { Duration } from "effect";

export const AGENT_WAKEUP = {
  TOPIC: "agent-wakeups",
  PATH: "/api/agents/wakeups",
  MAX_DURATION_SECONDS: 300,
  RETAINED_PAST_DUE: Duration.hours(1),
  RETAINED_LONGEST: Duration.days(7),
  FAILED_AGAIN: Duration.minutes(1),
  PUBLISH_WAIT: Duration.seconds(5),
} as const;
