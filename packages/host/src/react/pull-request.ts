import { PULL_REQUEST_PART, type PullRequestPart } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import type { RepositoryPullRequestParams } from "@repo/features/pull-request-view";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

interface Resting {
  readonly rests?: true;
}

function partAsked(
  part: PullRequestPart,
  pullRequest: RepositoryPullRequestParams | undefined,
  { rests }: Resting,
) {
  if (pullRequest === undefined) return undefined;
  const { workspaceId, repository, number } = pullRequest;

  return {
    ids: [workspaceId, repository, String(number)],
    follow: {
      kind: ACT_KIND.PULL_REQUESTS_PART_FOLLOW,
      retry: ACT_KIND.PULL_REQUESTS_PART_RETRY,
      key: { part, workspaceId, repository, number },
    },
    ...(rests && { rests }),
  } as const;
}

export function pullRequestQuery(
  key: RepositoryPullRequestParams | undefined,
  resting: Resting = {},
) {
  return liveReadQuery(
    LIVE_READ.REPOSITORY_PULL_REQUEST,
    partAsked(PULL_REQUEST_PART.PULL_REQUEST, key, resting),
  );
}

export function pullRequestChecksQuery(
  key: RepositoryPullRequestParams | undefined,
  resting: Resting = {},
) {
  return liveReadQuery(
    LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS,
    partAsked(PULL_REQUEST_PART.CHECKS, key, resting),
  );
}

export function pullRequestConversationQuery(
  key: RepositoryPullRequestParams | undefined,
  resting: Resting = {},
) {
  return liveReadQuery(
    LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION,
    partAsked(PULL_REQUEST_PART.CONVERSATION, key, resting),
  );
}

export function reviewOptionsQuery(
  key: RepositoryPullRequestParams | undefined,
  resting: Resting = {},
) {
  return liveReadQuery(
    LIVE_READ.REPOSITORY_REVIEW_OPTIONS,
    partAsked(PULL_REQUEST_PART.REVIEW_OPTIONS, key, resting),
  );
}

export function pullRequestPublishedQuery(
  key: RepositoryPullRequestParams | undefined,
  resting: Resting = {},
) {
  return liveReadQuery(
    LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED,
    partAsked(PULL_REQUEST_PART.PUBLISHED, key, resting),
  );
}
