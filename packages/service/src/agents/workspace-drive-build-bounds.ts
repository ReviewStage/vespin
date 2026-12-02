import { BOOT_BOUNDS } from "@repo/features/agent-boot";
import { Duration } from "effect";

export const WORKSPACE_DRIVE_BUILD = {
  TOPIC: "workspace-drive-builds",
  PATH: "/api/agents/workspace-drive-builds",
  MAX_DURATION_SECONDS: 800,
  RETENTION: Duration.millis(BOOT_BOUNDS.BUILDING_DEADLINE_MS),
  FILLING_AGAIN: Duration.seconds(5),
  FAILED_AGAIN: Duration.seconds(15),
  PUBLISH_WAIT: Duration.seconds(5),
} as const;
