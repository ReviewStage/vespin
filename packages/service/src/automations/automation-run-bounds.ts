import { Duration } from "effect";

export const AUTOMATION_RUNS = {
  TOPIC: "automation-runs",
  PATH: "/api/automations/runs",
  MAX_DURATION_SECONDS: 300,
  PUBLISH_WAIT: Duration.seconds(5),
  RETAINED_PAST_DUE: Duration.hours(1),
  FAILED_AGAIN: Duration.minutes(1),
  DUE_PER_SWEEP: 1_000,
} as const;
