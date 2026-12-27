import { Duration } from "effect";

export const AUTOMATION_RUNS = {
  TOPIC: "automation-runs",
  PATH: "/api/automations/runs",
  MAX_DURATION_SECONDS: 300,
  PUBLISH_WAIT: Duration.seconds(5),
} as const;
