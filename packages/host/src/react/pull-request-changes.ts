import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import type { RepositoryPullRequestParams } from "@repo/features/pull-request-view";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function pullRequestChangesQuery(
  pullRequest: RepositoryPullRequestParams | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
    pullRequest === undefined
      ? undefined
      : {
          ids: [pullRequest.workspaceId, pullRequest.repository, String(pullRequest.number)],
          follow: {
            kind: ACT_KIND.PULL_REQUESTS_PART_FOLLOW,
            retry: ACT_KIND.PULL_REQUESTS_PART_RETRY,
            key: {
              part: PULL_REQUEST_PART.CHANGES,
              workspaceId: pullRequest.workspaceId,
              repository: pullRequest.repository,
              number: pullRequest.number,
            },
          },
          ...(rests && { rests }),
        },
  );
}
