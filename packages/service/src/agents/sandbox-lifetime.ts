import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { SANDBOX_STOP_AFTER } from "@repo/sandbox";
import { Duration } from "effect";
import { DRIVE_BUILD_LIMIT } from "./workspace-drive-build-vocabulary.js";

const LONGEST_USE = Duration.max(Duration.millis(TURN_DEADLINE.CAP_MS), DRIVE_BUILD_LIMIT);

const START_AND_PUT_AWAY = Duration.sum(
  Duration.millis(TURN_DEADLINE.PICKUP_MS),
  SANDBOX_STOP_AFTER,
);

export const SANDBOX_UNEXTENDED_CAP = Duration.sum(LONGEST_USE, START_AND_PUT_AWAY);
