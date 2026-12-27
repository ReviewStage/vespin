import { recordAgentPullRequests } from "../models/agent-pull-requests.js";
import type { StoredPullRequest } from "../schemas/agent.js";
import { asMember } from "./tasks.js";

export const openedPullRequest = (
  userId: string,
  agentId: string,
  pullRequest: StoredPullRequest,
  repository = "acme/api",
  headBranch = `agent/${pullRequest.number}`,
  failedChecks: readonly string[] = [],
) =>
  asMember(userId, (db) =>
    recordAgentPullRequests(db, agentId, [{ repository, headBranch, pullRequest, failedChecks }]),
  );
