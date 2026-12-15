import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { TASK_AGENTS_STATUS } from "@repo/features/task-agents-model";
import { describe, expect, it } from "vitest";
import { GLYPH } from "./glyph.js";
import { pullRequestRowMark, taskRowAgentsHeard, taskRowHasAgentMarks } from "./task-row-model.js";
import { STATUS_TONE } from "./tokens/status-tone.js";

describe("pullRequestRowMark", () => {
  it("maps each pull request state to the desktop sidebar glyph, tone, and VoiceOver words", () => {
    expect(pullRequestRowMark({ state: PULL_REQUEST_STATE.OPEN })).toEqual({
      symbol: GLYPH.PULL_REQUEST,
      tone: STATUS_TONE.COMPLETE,
      heard: "Pull request Open",
    });

    expect(pullRequestRowMark({ state: PULL_REQUEST_STATE.DRAFT })).toEqual({
      symbol: GLYPH.PULL_REQUEST_DRAFT,
      tone: STATUS_TONE.NEUTRAL,
      heard: "Pull request Draft",
    });

    expect(pullRequestRowMark({ state: PULL_REQUEST_STATE.OPEN, queued: true })).toEqual({
      symbol: GLYPH.MERGED,
      tone: STATUS_TONE.ATTENTION,
      heard: "Pull request Queued",
    });

    expect(pullRequestRowMark({ state: PULL_REQUEST_STATE.MERGED })).toEqual({
      symbol: GLYPH.MERGED,
      tone: STATUS_TONE.MERGED,
      heard: "Pull request Merged",
    });

    expect(pullRequestRowMark({ state: PULL_REQUEST_STATE.CLOSED })).toEqual({
      symbol: GLYPH.PULL_REQUEST_CLOSED,
      tone: STATUS_TONE.DANGER,
      heard: "Pull request Closed",
    });
  });

  it("ignores queued on non-open pull requests", () => {
    expect(pullRequestRowMark({ state: PULL_REQUEST_STATE.MERGED, queued: true })).toEqual({
      symbol: GLYPH.MERGED,
      tone: STATUS_TONE.MERGED,
      heard: "Pull request Merged",
    });
  });
});

describe("taskRowHasAgentMarks", () => {
  it("reports marks when a pull request stands on an otherwise quiet agent row", () => {
    expect(taskRowHasAgentMarks(undefined, undefined)).toBe(false);
    expect(taskRowHasAgentMarks({ kind: TASK_AGENTS_STATUS.NONE }, undefined)).toBe(false);
    expect(taskRowHasAgentMarks(undefined, { state: PULL_REQUEST_STATE.OPEN })).toBe(true);
    expect(
      taskRowHasAgentMarks({ kind: TASK_AGENTS_STATUS.FAILED }, { state: PULL_REQUEST_STATE.OPEN }),
    ).toBe(true);
  });
});

describe("taskRowAgentsHeard", () => {
  it("announces the pull request before the failed state when an agent has both", () => {
    expect(
      taskRowAgentsHeard({ kind: TASK_AGENTS_STATUS.FAILED }, { state: PULL_REQUEST_STATE.OPEN }),
    ).toEqual(["Pull request Open", "Failed"]);
  });

  it("announces the pull request alone when only a pull request is present", () => {
    expect(taskRowAgentsHeard(undefined, { state: PULL_REQUEST_STATE.DRAFT })).toEqual([
      "Pull request Draft",
      undefined,
    ]);
  });

  it("does not duplicate the pull request when agents already carries one", () => {
    expect(
      taskRowAgentsHeard(
        {
          kind: TASK_AGENTS_STATUS.PULL_REQUEST,
          pullRequest: { state: PULL_REQUEST_STATE.OPEN },
        },
        { state: PULL_REQUEST_STATE.OPEN, queued: true },
      ),
    ).toEqual(["Pull request Queued"]);
  });

  it("keeps task-level agent status wording when no row pull request is passed", () => {
    expect(
      taskRowAgentsHeard(
        {
          kind: TASK_AGENTS_STATUS.PULL_REQUEST,
          pullRequest: { state: PULL_REQUEST_STATE.MERGED },
        },
        undefined,
      ),
    ).toEqual(["Pull request Merged"]);
  });
});
