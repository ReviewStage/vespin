import assert from "node:assert/strict";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { SANDBOX_STOP_AFTER } from "@repo/sandbox";
import { Duration } from "effect";
import { it } from "vitest";
import { SANDBOX_UNEXTENDED_CAP } from "./sandbox-lifetime.js";
import { DRIVE_BUILD_BOUNDS } from "./workspace-drive-build-vocabulary.js";

it.each([
  { use: "a turn to its cap", lasts: Duration.millis(TURN_DEADLINE.CAP_MS) },
  {
    use: "a seed build through every round",
    lasts: Duration.times(DRIVE_BUILD_BOUNDS.ROUND_LIMIT, DRIVE_BUILD_BOUNDS.ROUNDS),
  },
])("a box its provider cannot extend outlives $use, its start, and its put-away", ({ lasts }) => {
  const needed = Duration.sum(
    lasts,
    Duration.sum(Duration.millis(TURN_DEADLINE.PICKUP_MS), SANDBOX_STOP_AFTER),
  );

  assert.ok(Duration.isGreaterThanOrEqualTo(SANDBOX_UNEXTENDED_CAP, needed));
});
