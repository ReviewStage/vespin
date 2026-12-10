import assert from "node:assert/strict";
import { temporaryDirectory } from "@repo/runtime/testing";
import { NOTIFICATIONS_STATUS } from "@repo/settings/settings-controls";
import { test } from "vitest";
import { keptNotificationsAnswer } from "./notifications-answer.js";

test("a relaunch starts from the answer macOS gave the last run", async (t) => {
  const stateRoot = await temporaryDirectory(t, "notifications-answer-");
  const firstRun = keptNotificationsAnswer({ directory: () => stateRoot });

  assert.equal(firstRun.status(), NOTIFICATIONS_STATUS.UNKNOWN);
  firstRun.answered(NOTIFICATIONS_STATUS.ON);

  assert.equal(
    keptNotificationsAnswer({ directory: () => stateRoot }).status(),
    NOTIFICATIONS_STATUS.ON,
  );
});
