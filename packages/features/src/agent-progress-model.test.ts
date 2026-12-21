import { describe, expect, it } from "vitest";
import { agentProgress, PROGRESS_STATE, progressStanding } from "./agent-progress-model.js";
import { AGENT_MILESTONE, AGENT_STATUS, type AgentMilestone } from "./agent-wire.js";

const STARTED: AgentMilestone = { kind: AGENT_MILESTONE.STARTED, at: 1 };

const OPENED: AgentMilestone = { kind: AGENT_MILESTONE.PULL_REQUEST_OPENED, at: 2, number: 7 };

function checks(kind: AgentMilestone["kind"], at: number, number = 7): AgentMilestone {
  return { kind, at, number };
}

function progressOf(
  milestones: readonly AgentMilestone[] | undefined,
  rest: Partial<Parameters<typeof agentProgress>[0]> = {},
) {
  return agentProgress({
    status: AGENT_STATUS.COMPLETED,
    createdAt: 1,
    ...(milestones === undefined ? undefined : { milestones }),
    ...rest,
  });
}

describe("agentProgress", () => {
  it("counts each rerun under the failed step, and keeps the count once the checks pass", () => {
    const failing = [
      STARTED,
      OPENED,
      checks(AGENT_MILESTONE.CHECKS_FAILED, 3),
      checks(AGENT_MILESTONE.CHECKS_RERUN, 4),
      checks(AGENT_MILESTONE.CHECKS_FAILED, 5),
      checks(AGENT_MILESTONE.CHECKS_RERUN, 6),
    ];

    const running = progressOf(failing);
    const passed = progressOf([...failing, checks(AGENT_MILESTONE.CHECKS_PASSED, 7)]);

    expect(running.steps).toHaveLength(3);
    expect(running.steps[2]).toMatchObject({
      state: PROGRESS_STATE.FAILED,
      retry: { count: 2, state: PROGRESS_STATE.WORKING },
    });
    expect(running.done).toBe(2);
    expect(passed.steps[2]?.retry).toMatchObject({ count: 2, state: PROGRESS_STATE.DONE });
    expect(passed.done).toBe(3);
  });

  it("starts a new step for a failure after the checks passed, and keeps two pull requests apart", () => {
    const { steps } = progressOf([
      checks(AGENT_MILESTONE.CHECKS_FAILED, 1),
      checks(AGENT_MILESTONE.CHECKS_FAILED, 2, 8),
      checks(AGENT_MILESTONE.CHECKS_RERUN, 3),
      checks(AGENT_MILESTONE.CHECKS_PASSED, 4),
      checks(AGENT_MILESTONE.CHECKS_FAILED, 5),
    ]);

    expect(steps.map((step) => step.retry?.count)).toEqual([1, undefined, undefined]);
    expect(steps.map(progressStanding)).toEqual([
      PROGRESS_STATE.DONE,
      PROGRESS_STATE.FAILED,
      PROGRESS_STATE.FAILED,
    ]);
  });

  it("draws a rerun whose failure was never recorded as a step of its own", () => {
    const { steps } = progressOf([
      checks(AGENT_MILESTONE.CHECKS_RERUN, 1),
      checks(AGENT_MILESTONE.CHECKS_PASSED, 2),
    ]);

    expect(steps.map((step) => step.title)).toEqual(["Checks rerun", "Checks passed"]);
  });

  it("stops showing checks as running once their pull request merged", () => {
    const { steps } = progressOf([
      checks(AGENT_MILESTONE.CHECKS_FAILED, 1),
      checks(AGENT_MILESTONE.CHECKS_RERUN, 2),
      checks(AGENT_MILESTONE.MERGED, 3),
    ]);

    expect(steps.map(progressStanding)).not.toContain(PROGRESS_STATE.WORKING);
  });

  it("counts a continuation under the failure it followed", () => {
    const { steps } = progressOf(
      [
        STARTED,
        { kind: AGENT_MILESTONE.FAILED, at: 2 },
        { kind: AGENT_MILESTONE.CONTINUED, at: 3 },
      ],
      { status: AGENT_STATUS.RUNNING },
    );

    expect(steps[1]).toMatchObject({ state: PROGRESS_STATE.FAILED, retry: { count: 1 } });
    expect(steps.at(-1)).toMatchObject({ state: PROGRESS_STATE.WORKING });
  });

  it("counts a continuation under its failure when a pull request step came between them", () => {
    const { steps } = progressOf([
      { kind: AGENT_MILESTONE.FAILED, at: 2 },
      checks(AGENT_MILESTONE.MERGED, 3),
      { kind: AGENT_MILESTONE.CONTINUED, at: 4 },
      checks(AGENT_MILESTONE.CLOSED, 5, 8),
      { kind: AGENT_MILESTONE.FAILED, at: 6 },
    ]);

    expect(steps.map((step) => step.title)).toEqual(["Failed", "Merged", "Closed", "Failed"]);
    expect(steps.map((step) => step.retry?.count)).toEqual([1, undefined, undefined, undefined]);
  });

  it("shows Stopped for a canceled agent that has not settled yet", () => {
    const { steps } = progressOf([STARTED], { status: AGENT_STATUS.CANCELED });

    expect(steps.at(-1)).toMatchObject({ state: PROGRESS_STATE.STOPPED });
  });

  it("places Finished by when the agent settled, before a later merge", () => {
    const { steps } = progressOf([STARTED, OPENED, checks(AGENT_MILESTONE.MERGED, 9)], {
      settledAt: 5,
    });

    expect(steps.map((step) => step.title)).toEqual(["Started", "Opened #7", "Finished", "Merged"]);
  });

  it("has a start for an agent listed without its log", () => {
    expect(progressOf(undefined, { settledAt: 5 }).steps.map((step) => step.title)).toEqual([
      "Started",
      "Finished",
    ]);
  });
});
