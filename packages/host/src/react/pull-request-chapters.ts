import { LIVE_READ } from "@repo/features/live-wire";
import type { RepositoryPullRequestParams } from "@repo/features/pull-request-view";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function pullRequestChaptersQuery(
  { workspaceId, repository, number }: RepositoryPullRequestParams,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS, {
    ids: [workspaceId, repository, String(number)],
    follow: {
      kind: ACT_KIND.CHAPTERS_REPOSITORY_FOLLOW,
      retry: ACT_KIND.CHAPTERS_REPOSITORY_RETRY,
      key: { workspaceId, repository, number },
    },
    ...(rests && { rests }),
  });
}
