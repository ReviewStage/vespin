import type { RedPullRequestCandidate } from "@repo/database/models/red-pull-requests";
import { describe, expect, it } from "vitest";
import { conflictingPullRequests, type PullRequestStanding } from "./conflicting-pull-requests.js";

function candidate(number: number): RedPullRequestCandidate {
  return {
    organizationId: "workspace-1",
    repository: "Acme/API",
    number,
    title: `Fix ${number}`,
    url: `https://github.com/acme/api/pull/${number}`,
    agentId: `agent-${number}`,
    agentUserId: "user-1",
    taskId: `task-${number}`,
    taskName: `Task ${number}`,
    managerAgentId: "manager-1",
    managerUserId: "user-1",
  };
}

function standing(
  number: number,
  mergeable: string,
  headRefOid = `head-${number}`,
  state = "OPEN",
): PullRequestStanding {
  return { number, state, headRefOid, mergeable };
}

describe("conflicting pull requests", () => {
  it("are the open ones GitHub reads as conflicting, told again only once their head moves", () => {
    const candidates = [1, 2, 3, 4].map(candidate);

    const today = conflictingPullRequests(candidates, [
      standing(1, "CONFLICTING"),
      standing(2, "MERGEABLE"),
      standing(3, "UNKNOWN"),
      standing(4, "CONFLICTING", "head-4", "CLOSED"),
    ]);

    const tomorrow = conflictingPullRequests(candidates, [standing(1, "CONFLICTING")]);
    const pushed = conflictingPullRequests(candidates, [standing(1, "CONFLICTING", "head-1b")]);

    expect(today.map((each) => each.candidate.number)).toEqual([1]);
    expect(tomorrow.map((each) => each.clientKey)).toEqual(today.map((each) => each.clientKey));
    expect(pushed[0]?.clientKey).not.toEqual(today[0]?.clientKey);
  });
});
