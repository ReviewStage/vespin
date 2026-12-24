import { recordAgentPullRequests } from "../models/agent-pull-requests.js";
import type { StoredPullRequest } from "../schemas/agent.js";

export const openedPullRequest = (
  userId: string,
  agentId: string,
  pullRequest: StoredPullRequest,
  repository = "acme/api",
  headBranch = `agent/${pullRequest.number}`,
  failedChecks: readonly string[] = [],
) =>
  recordAgentPullRequests(userId, agentId, [{ repository, headBranch, pullRequest, failedChecks }]);
