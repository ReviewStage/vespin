import assert from "node:assert/strict";
import { expect, test } from "vitest";
import { AGENT_STATUS } from "./agent-wire.js";
import { automationTriggerText, RUNS_SHOWN, shownRuns } from "./automation-list-model.js";
import { AUTOMATION_FIRING, AUTOMATION_RUN_STATUS, AUTOMATION_TRIGGER } from "./automation-wire.js";

const NOW = Date.UTC(2026, 6, 1);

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

  assert.equal(automationTriggerText(trigger, [], NOW, "UTC"), "Every hour at :30");
  assert.equal(
    automationTriggerText({ ...trigger, timezone: "Asia/Kolkata" }, [], NOW, "UTC"),
    "Every hour at :30 India Standard Time",
  );
});

test("a schedule that runs once names its year only when read in another", () => {
  const trigger = {
    kind: AUTOMATION_TRIGGER.SCHEDULE,
    at: "2026-12-24T09:00",
    timezone: "UTC",
  } as const;

  expect(automationTriggerText(trigger, [], NOW, "UTC")).toBe("Once · Dec 24, 9:00 AM");
  expect(automationTriggerText(trigger, [], Date.UTC(2027, 6, 1), "UTC")).toBe(
    "Once · Dec 24, 2026, 9:00 AM",
  );
});
