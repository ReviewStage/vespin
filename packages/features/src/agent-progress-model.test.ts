import { describe, expect, it } from "vitest";
import { agentProgress, PROGRESS_STATE } from "./agent-progress-model.js";
import {
  AGENT_MILESTONE,
  AGENT_STATUS,
  type AgentMilestone,
  PULL_REQUEST_STATE,
} from "./agent-wire.js";

function on(kind: AgentMilestone["kind"], at: number, number = 7): AgentMilestone {
  return { kind, at, number };
}

function idle(...milestones: readonly AgentMilestone[]) {
  return agentProgress({ status: AGENT_STATUS.COMPLETED, milestones });
}

describe("agentProgress", () => {
  it("tells a pull request's checks as one step that counts its reruns", () => {
    const failing = [
      on(AGENT_MILESTONE.PULL_REQUEST_OPENED, 1),
      on(AGENT_MILESTONE.CHECKS_FAILED, 2),
      on(AGENT_MILESTONE.CHECKS_RERUN, 3),
      { ...on(AGENT_MILESTONE.CHECKS_FAILED, 4), failedChecks: ["lint"] },
    ];

    const opened = { state: PROGRESS_STATE.DONE, title: "Opened #7", at: 1, retries: 0 };

    expect(idle(...failing)).toEqual({
      state: PROGRESS_STATE.FAILED,
      steps: [
        opened,
        { state: PROGRESS_STATE.FAILED, title: "Checks failed: lint", at: 4, retries: 1 },
      ],
    });

    expect(
      idle(...failing, on(AGENT_MILESTONE.CHECKS_RERUN, 5), on(AGENT_MILESTONE.CHECKS_PASSED, 6)),
    ).toEqual({
      state: PROGRESS_STATE.DONE,
      steps: [opened, { state: PROGRESS_STATE.DONE, title: "Checks passed", at: 6, retries: 2 }],
    });
  });

  it("keeps two pull requests' checks apart, and stands failed while either fails", () => {
    const { state, steps } = idle(
      on(AGENT_MILESTONE.CHECKS_FAILED, 1),
      on(AGENT_MILESTONE.CHECKS_FAILED, 2, 8),
      on(AGENT_MILESTONE.CHECKS_RERUN, 3),
      on(AGENT_MILESTONE.CHECKS_PASSED, 4),
    );

    expect(steps.map((step) => step.title)).toEqual(["Checks failed", "Checks passed"]);
    expect(state).toBe(PROGRESS_STATE.FAILED);
  });

  it("leaves out the steps every agent takes", () => {
    const { steps } = idle(
      on(AGENT_MILESTONE.STARTED, 1),
      on(AGENT_MILESTONE.CHECKS_PASSED, 2),
      on(AGENT_MILESTONE.QUEUED, 3),
      on(AGENT_MILESTONE.DEQUEUED, 4),
      on(AGENT_MILESTONE.MERGED, 5),
    );

    expect(steps.map((step) => step.title)).toEqual(["Merged #7"]);
  });

  it("is done once a pull request with failing or running checks merged", () => {
    const failed = idle(on(AGENT_MILESTONE.CHECKS_FAILED, 1), on(AGENT_MILESTONE.MERGED, 2));
    const running = idle(on(AGENT_MILESTONE.CHECKS_RERUN, 1), on(AGENT_MILESTONE.MERGED, 2));

    expect(failed.state).toBe(PROGRESS_STATE.DONE);
    expect(running.state).toBe(PROGRESS_STATE.DONE);
    expect(running.steps.map((step) => step.state)).not.toContain(PROGRESS_STATE.WORKING);
  });

  it("stands where a reopened pull request's checks do, but not a closed one's", () => {
    const milestones = [on(AGENT_MILESTONE.CLOSED, 1), on(AGENT_MILESTONE.CHECKS_FAILED, 2)];
    const agent = { status: AGENT_STATUS.COMPLETED, milestones };
    const reopened = agentProgress(agent, { number: 7, state: PULL_REQUEST_STATE.OPEN });
    const closed = agentProgress(agent, { number: 7, state: PULL_REQUEST_STATE.CLOSED });

    expect(reopened.state).toBe(PROGRESS_STATE.FAILED);
    expect(closed.state).toBe(PROGRESS_STATE.DONE);
  });

  it("tells failed turns and their continuations as one step, and a repeated review once", () => {
    const { steps } = idle(
      { kind: AGENT_MILESTONE.FAILED, at: 1 },
      { kind: AGENT_MILESTONE.REVIEWED, at: 2, by: "Sam" },
      { kind: AGENT_MILESTONE.REVIEWED, at: 3, by: "Sam" },
      { kind: AGENT_MILESTONE.CONTINUED, at: 4 },
    );

    expect(steps).toEqual([
      { state: PROGRESS_STATE.DONE, title: "Reviewed by Sam", at: 3, retries: 0 },
      { state: PROGRESS_STATE.DONE, title: "Continued", at: 4, retries: 1 },
    ]);
  });

  it("stands where the agent does, over its pull request's checks", () => {
    const milestones = [on(AGENT_MILESTONE.CHECKS_FAILED, 1)];

    const standing = (status: Parameters<typeof agentProgress>[0]["status"]) =>
      agentProgress({ status, milestones }).state;

    expect(standing(AGENT_STATUS.RUNNING)).toBe(PROGRESS_STATE.WORKING);
    expect(standing(AGENT_STATUS.CANCELED)).toBe(PROGRESS_STATE.STOPPED);
    expect(agentProgress({ status: AGENT_STATUS.FAILED }).state).toBe(PROGRESS_STATE.FAILED);
  });
});
