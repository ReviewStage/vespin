import type { RedPullRequestCandidate } from "@repo/database/models/red-pull-requests";
import { CHECK_STATE, PULL_REQUEST_STATE, type PullRequestState } from "@repo/features/agent-wire";
import { describe, expect, it } from "vitest";
import {
  type RedPullRequestCheck,
  type RedPullRequestRead,
  redPullRequestsByManager,
  redPullRequestsText,
} from "./red-pull-requests.js";

const HOUR = 60 * 60 * 1000;

const NOW = Date.parse("2026-12-15T14:00:00Z");

function candidate(
  number: number,
  managerAgentId = "manager-1",
  overrides: Partial<RedPullRequestCandidate> = {},
): RedPullRequestCandidate {
  return {
    organizationId: "workspace-1",
    repository: "acme/api",
    number,
    title: `Fix ${number}`,
    url: `https://github.com/acme/api/pull/${number}`,
    agentId: `agent-${number}`,
    agentUserId: "user-1",
    taskId: `task-${number}`,
    taskName: `Task ${number}`,
    managerAgentId,
    managerUserId: "user-1",
    ...overrides,
  };
}

function failedAt(name: string, hoursAgo: number): RedPullRequestCheck {
  return { name, state: CHECK_STATE.FAILED, completedAt: NOW - hoursAgo * HOUR };
}

function read(
  of: RedPullRequestCandidate,
  checks: readonly RedPullRequestCheck[],
  state: PullRequestState = PULL_REQUEST_STATE.OPEN,
): RedPullRequestRead {
  return { candidate: of, state, checks };
}

const told = (reads: readonly RedPullRequestRead[]) =>
  redPullRequestsByManager(reads, NOW).map((batch) => [
    batch.managerAgentId,
    batch.pullRequests.map((red) => red.number),
  ]);

describe("redPullRequestsByManager", () => {
  it("tells a Manager about an open pull request only once its checks have failed for a day", () => {
    expect(
      told([
        read(candidate(1), [failedAt("test", 25)]),
        read(candidate(2), [failedAt("test", 23)]),
        read(candidate(3), [
          failedAt("lint", 30),
          { ...failedAt("test", 0), state: CHECK_STATE.PASSED },
        ]),
      ]),
    ).toEqual([["manager-1", [3, 1]]]);
  });

  it("skips drafts, closed, and merged pull requests, and ones with nothing failing", () => {
    expect(
      told([
        read(candidate(1), [failedAt("test", 48)], PULL_REQUEST_STATE.DRAFT),
        read(candidate(2), [failedAt("test", 48)], PULL_REQUEST_STATE.CLOSED),
        read(candidate(3), [failedAt("test", 48)], PULL_REQUEST_STATE.MERGED),
        read(candidate(4), [{ name: "test", state: CHECK_STATE.PENDING, completedAt: null }]),
        read(candidate(5), []),
      ]),
    ).toEqual([]);
  });

  it("batches per Manager and names a pull request two agents share once", () => {
    const shared = candidate(7, "manager-1");

    expect(
      told([
        read(candidate(1, "manager-2"), [failedAt("test", 30)]),
        read(shared, [failedAt("test", 30)]),
        read({ ...shared, agentId: "agent-other", repository: "ACME/api" }, [failedAt("test", 30)]),
      ]),
    ).toEqual([
      ["manager-2", [1]],
      ["manager-1", [7]],
    ]);
  });

  it("writes one line per pull request and fences the failing checks GitHub named", () => {
    const [batch] = redPullRequestsByManager(
      [
        read(candidate(4), [
          failedAt("lint", 72),
          failedAt("<test>", 50),
          failedAt("build", 50),
          failedAt("e2e", 50),
        ]),
      ],
      NOW,
    );

    if (batch === undefined) throw new Error("the pull request was not told");
    const text = redPullRequestsText(batch.pullRequests, NOW);

    expect(text).toContain(
      '- [acme/api#4](https://github.com/acme/api/pull/4): red for 3 days. Task "Task 4" (task id task-4), agent agent-4.',
    );
    expect(text).not.toContain("Fix 4");
    expect(text).toContain(
      "<failing-checks>\nacme/api#4: lint, &lt;test&gt;, build and 1 more\n</failing-checks>",
    );
  });
});
