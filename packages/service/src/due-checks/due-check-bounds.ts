import { Duration } from "effect";

export const DUE_CHECK = {
  TOPIC: "due-checks",
  PATH: "/api/maintenance/due-checks",
  MAX_DURATION_SECONDS: 300,
  LONGEST_DELAY: Duration.days(6),
  RETAINED_PAST_DUE: Duration.hours(1),
  FAILED_AGAIN: Duration.minutes(1),
  FAILED_AGAIN_LONGEST: Duration.minutes(15),
  PUBLISH_WAIT: Duration.seconds(5),
  REPUBLISH_CONCURRENCY: 10,
} as const;
