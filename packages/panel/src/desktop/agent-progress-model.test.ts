import {
  AGENT_MILESTONE,
  type AgentMilestone,
  CHECK_STATE,
  PULL_REQUEST_STATE,
  REVIEW_STATE,
} from "@repo/features/agent-wire";
import { describe, expect, it } from "vitest";
import { agentProgress, PROGRESS_MARK } from "./agent-progress-model.js";

function on(kind: AgentMilestone["kind"], at: number, number = 7): AgentMilestone {
  return { kind, at, number };
}

function titles(milestones: readonly AgentMilestone[]): readonly string[] {
  return agentProgress(milestones).map((step) => step.title);
}

describe("agentProgress", () => {
  it("tells a pull request's checks as one step that counts its reruns", () => {
    const failing = [
      on(AGENT_MILESTONE.PULL_REQUEST_OPENED, 1),
      on(AGENT_MILESTONE.CHECKS_FAILED, 2),
      on(AGENT_MILESTONE.CHECKS_RERUN, 3),
      { ...on(AGENT_MILESTONE.CHECKS_FAILED, 4), failedChecks: ["lint"] },
    ];

    const opened = {
      id: 0,
      mark: { kind: PROGRESS_MARK.PULL_REQUEST, state: PULL_REQUEST_STATE.OPEN, number: 7 },
      title: "Opened #7",
      at: 1,
      retries: 0,
    };

    const checks = (state: (typeof CHECK_STATE)[keyof typeof CHECK_STATE]) => ({
      kind: PROGRESS_MARK.CHECKS,
      state,
    });

    expect(agentProgress(failing)).toEqual([
      opened,
      { id: 1, mark: checks(CHECK_STATE.FAILED), title: "Checks failed: lint", at: 4, retries: 1 },
    ]);

    expect(
      agentProgress([
        ...failing,
        on(AGENT_MILESTONE.CHECKS_RERUN, 5),
        on(AGENT_MILESTONE.CHECKS_PASSED, 6),
      ]),
    ).toEqual([
      opened,
      { id: 1, mark: checks(CHECK_STATE.PASSED), title: "Checks passed", at: 6, retries: 2 },
    ]);
  });

  it("keeps two pull requests' checks apart", () => {
    expect(
      titles([
        on(AGENT_MILESTONE.CHECKS_FAILED, 1),
        on(AGENT_MILESTONE.CHECKS_FAILED, 2, 8),
        on(AGENT_MILESTONE.CHECKS_RERUN, 3),
        on(AGENT_MILESTONE.CHECKS_PASSED, 4),
      ]),
    ).toEqual(["Checks failed", "Checks passed"]);
  });

  it("keeps each step's id as an earlier step moves past it", () => {
    const before = [
      on(AGENT_MILESTONE.CHECKS_RERUN, 1),
      on(AGENT_MILESTONE.CHECKS_FAILED, 2, 8),
      on(AGENT_MILESTONE.CHECKS_PASSED, 3, 8),
    ];

    const ids = (milestones: readonly AgentMilestone[]) =>
      agentProgress(milestones).map(({ id }) => id);

    const [first, second] = ids(before);
    expect(ids([...before, on(AGENT_MILESTONE.CHECKS_FAILED, 4)])).toEqual([second, first]);
  });

  it("leaves out the steps every agent takes", () => {
    expect(
      titles([
        on(AGENT_MILESTONE.STARTED, 1),
        on(AGENT_MILESTONE.CHECKS_PASSED, 2),
        on(AGENT_MILESTONE.QUEUED, 3),
        on(AGENT_MILESTONE.DEQUEUED, 4),
        on(AGENT_MILESTONE.MERGED, 5),
      ]),
    ).toEqual(["Merged #7"]);
  });

  it("stops telling checks as running, in their place, once their pull request merged", () => {
    const steps = agentProgress([
      on(AGENT_MILESTONE.CHECKS_RERUN, 1),
      { ...on(AGENT_MILESTONE.REVIEWED, 2), by: "Sam", review: REVIEW_STATE.APPROVED },
      on(AGENT_MILESTONE.MERGED, 3),
    ]);

    expect(steps.map((step) => step.title)).toEqual([
      "Checks rerun",
      "Approved by Sam",
      "Merged #7",
    ]);

    expect(steps[0]).toEqual({ id: 0, title: "Checks rerun", at: 1, retries: 1 });
  });

  it("keeps the same review of two pull requests apart", () => {
    const approved = { by: "Sam", review: REVIEW_STATE.APPROVED };

    expect(
      titles([
        { ...on(AGENT_MILESTONE.REVIEWED, 1), ...approved },
        { ...on(AGENT_MILESTONE.REVIEWED, 2, 8), ...approved },
      ]),
    ).toEqual(["Approved by Sam", "Approved by Sam"]);
  });

  it("tells failed turns and their continuations as one step, and a repeated review once", () => {
    expect(
      agentProgress([
        { kind: AGENT_MILESTONE.FAILED, at: 1 },
        { kind: AGENT_MILESTONE.REVIEWED, at: 2, by: "Sam", review: REVIEW_STATE.APPROVED },
        { kind: AGENT_MILESTONE.REVIEWED, at: 3, by: "Sam", review: REVIEW_STATE.APPROVED },
        { kind: AGENT_MILESTONE.CONTINUED, at: 4 },
      ]),
    ).toEqual([
      {
        id: 1,
        mark: { kind: PROGRESS_MARK.REVIEW, state: REVIEW_STATE.APPROVED },
        title: "Approved by Sam",
        at: 3,
        retries: 0,
      },
      { id: 0, title: "Continued", at: 4, retries: 1 },
    ]);
  });
});
