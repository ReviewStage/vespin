import { Duration } from "effect";

export const GITHUB_DELIVERY_READ = {
  TOPIC: "github-delivery-reads",
  PATH: "/api/github/delivery-reads",
  MAX_DURATION_SECONDS: 300,
  RETAINED: Duration.hours(1),
  FAILED_AGAIN: Duration.minutes(1),
  PUBLISH_WAIT: Duration.seconds(5),
} as const;
