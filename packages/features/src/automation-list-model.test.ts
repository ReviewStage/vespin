import assert from "node:assert/strict";
import { expect, test } from "vitest";
import { AGENT_STATUS } from "./agent-wire.js";
import {
  aggregateAutomationRunDays,
  automationRunOutcome,
  automationTriggerText,
  RUNS_SHOWN,
  shownRuns,
} from "./automation-list-model.js";
import {
  AUTOMATION_FIRING,
  AUTOMATION_RUN_OUTCOME,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
} from "./automation-wire.js";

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

function sampleRun(
  n: number,
  firedAt: number,
  patch: Partial<AutomationRunSummary> = {},
): AutomationRunSummary {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    firing: { kind: AUTOMATION_FIRING.MANUAL },
    status: AUTOMATION_RUN_STATUS.STARTED,
    reason: null,
    agent: {
      id: `00000000-0000-4000-8000-a${String(n).padStart(11, "0")}`,
      title: null,
      status: AGENT_STATUS.COMPLETED,
    },
    firedAt,
    settledAt: firedAt + 60_000,
    ...patch,
  };
}

test("automationRunOutcome maps run statuses and agent standings to the four chart outcomes", () => {
  const at = Date.parse("2026-10-20T12:00:00Z");

  expect(
    automationRunOutcome(sampleRun(1, at, { status: AUTOMATION_RUN_STATUS.SKIPPED, agent: null })),
  ).toBe(AUTOMATION_RUN_OUTCOME.SKIPPED);

  expect(
    automationRunOutcome(sampleRun(2, at, { status: AUTOMATION_RUN_STATUS.FAILED, agent: null })),
  ).toBe(AUTOMATION_RUN_OUTCOME.FAILED);

  expect(
    automationRunOutcome(sampleRun(3, at, { status: AUTOMATION_RUN_STATUS.QUEUED, agent: null })),
  ).toBe(AUTOMATION_RUN_OUTCOME.IN_PROGRESS);

  expect(
    automationRunOutcome(
      sampleRun(4, at, {
        agent: {
          id: "00000000-0000-4000-8000-000000000004",
          title: null,
          status: AGENT_STATUS.STARTING,
        },
      }),
    ),
  ).toBe(AUTOMATION_RUN_OUTCOME.IN_PROGRESS);

  expect(
    automationRunOutcome(
      sampleRun(5, at, {
        agent: {
          id: "00000000-0000-4000-8000-000000000005",
          title: null,
          status: AGENT_STATUS.RUNNING,
        },
      }),
    ),
  ).toBe(AUTOMATION_RUN_OUTCOME.IN_PROGRESS);

  expect(
    automationRunOutcome(
      sampleRun(6, at, {
        agent: {
          id: "00000000-0000-4000-8000-000000000006",
          title: null,
          status: AGENT_STATUS.FAILED,
        },
      }),
    ),
  ).toBe(AUTOMATION_RUN_OUTCOME.FAILED);

  expect(automationRunOutcome(sampleRun(7, at))).toBe(AUTOMATION_RUN_OUTCOME.SUCCEEDED);

  expect(automationRunOutcome(sampleRun(8, at, { agent: null }))).toBe(
    AUTOMATION_RUN_OUTCOME.SUCCEEDED,
  );
});

test("aggregateAutomationRunDays buckets outcomes by UTC day and filters to the requested range", () => {
  const runs = [
    sampleRun(1, Date.parse("2026-10-18T23:00:00Z")),
    sampleRun(2, Date.parse("2026-10-20T08:00:00Z")),
    sampleRun(3, Date.parse("2026-10-20T14:00:00Z"), {
      status: AUTOMATION_RUN_STATUS.SKIPPED,
      agent: null,
    }),
    sampleRun(4, Date.parse("2026-10-20T18:00:00Z"), {
      status: AUTOMATION_RUN_STATUS.FAILED,
      agent: null,
    }),
    sampleRun(5, Date.parse("2026-10-22T09:00:00Z"), {
      agent: {
        id: "00000000-0000-4000-8000-000000000005",
        title: null,
        status: AGENT_STATUS.RUNNING,
      },
    }),
    sampleRun(6, Date.parse("2026-10-25T09:00:00Z")),
  ];

  expect(aggregateAutomationRunDays(runs, { from: "2026-10-19", to: "2026-10-23" })).toEqual([
    { day: "2026-10-20", succeeded: 1, failed: 1, skipped: 1, inProgress: 0 },
    { day: "2026-10-22", succeeded: 0, failed: 0, skipped: 0, inProgress: 1 },
  ]);
});
