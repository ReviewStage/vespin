import { Duration } from "effect";

export const SANDBOX_USAGE_CHECK = {
  TOPIC: "sandbox-usage-checks",
  PATH: "/api/billing/sandbox-usage-checks",
  MAX_DURATION_SECONDS: 60,
  STOP_MARGIN: Duration.minutes(5),
  CHECK_AGAIN: Duration.minutes(5),
  INSTABOX_HOUR_MARGIN: Duration.minutes(2),
  FIGURES_AWAITED_LONGEST: Duration.days(1),
  RETAINED_PAST_DUE: Duration.hours(1),
  FAILED_AGAIN: Duration.minutes(1),
  PUBLISH_WAIT: Duration.seconds(5),
} as const;

export const USAGE_SEND = {
  TOPIC: "usage-sends",
  PATH: "/api/billing/usage-sends",
  MAX_DURATION_SECONDS: 120,
  RETENTION: Duration.days(1),
  FAILED_AGAIN: Duration.minutes(5),
  PUBLISH_WAIT: Duration.seconds(5),
} as const;
