import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_STATUS } from "./agent-wire.js";
import { automationTriggerText, RUNS_SHOWN, shownRuns } from "./automation-list-model.js";
import { AUTOMATION_FIRING, AUTOMATION_RUN_STATUS, AUTOMATION_TRIGGER } from "./automation-wire.js";

/** The run fired at `at`, its agent at work. */
function workingRun(at: number) {
  return {
    id: `00000000-0000-4000-8000-${String(at).padStart(12, "0")}`,
    firing: { kind: AUTOMATION_FIRING.MANUAL },
    status: AUTOMATION_RUN_STATUS.STARTED,
    reason: null,
    agent: {
      id: "00000000-0000-4000-8000-a00000000000",
      title: null,
      status: AGENT_STATUS.RUNNING,
    },
    firedAt: at,
    settledAt: null,
  } as const;
}

test("a run held below a workspace's newest page of a hundred, which the live read no longer refreshes, is never shown running", () => {
  const runs = Array.from({ length: 101 }, (_, index) => workingRun(101 - index));

  assert.equal(shownRuns(runs, RUNS_SHOWN.RUNNING).length, 100);
});

test("a schedule at a minute past every hour reads as hourly at that minute, as the editor reads it", () => {
  const trigger = {
    kind: AUTOMATION_TRIGGER.SCHEDULE,
    cron: "30 * * * *",
    timezone: "UTC",
  } as const;

  assert.equal(automationTriggerText(trigger, [], "UTC"), "Every hour at :30");
  assert.equal(
    automationTriggerText({ ...trigger, timezone: "Asia/Kolkata" }, [], "UTC"),
    "Every hour at :30 India Standard Time",
  );
});
