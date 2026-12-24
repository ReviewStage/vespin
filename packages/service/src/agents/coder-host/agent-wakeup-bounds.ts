import { Duration } from "effect";

export const AGENT_WAKEUP = {
  RETAINED_PAST_DUE: Duration.hours(1),
  RETAINED_LONGEST: Duration.days(7),
} as const;
