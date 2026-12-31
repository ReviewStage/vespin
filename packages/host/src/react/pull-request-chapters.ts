import { LIVE_READ } from "@repo/features/live-wire";
import type { RepositoryPullRequestParams } from "@repo/features/pull-request-view";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function pullRequestChaptersQuery(
  pullRequest: RepositoryPullRequestParams | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS,
    pullRequest === undefined
      ? undefined
      : {
          ids: [pullRequest.workspaceId, pullRequest.repository, String(pullRequest.number)],
          follow: {
            kind: ACT_KIND.CHAPTERS_REPOSITORY_FOLLOW,
            retry: ACT_KIND.CHAPTERS_REPOSITORY_RETRY,
            key: {
              workspaceId: pullRequest.workspaceId,
              repository: pullRequest.repository,
              number: pullRequest.number,
            },
          },
          ...(rests && { rests }),
        },
  );
}
