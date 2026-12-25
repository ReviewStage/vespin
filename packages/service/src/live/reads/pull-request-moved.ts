import { queryBuilder } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { githubPullRequestMove } from "@repo/database/schemas/github-pull-request-move";
import { TOPIC } from "@repo/database/sync/notification";
import { githubPullRequestMoveSync } from "@repo/database/sync/tables";
import { REPOSITORY_PULL_REQUEST_MOVED_READ } from "@repo/features/pull-request-moved-live";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { pullRequestNumberOf } from "../../agents/asked-pull-request.js";
import { reachedRepository } from "../../github/repository-pull-request.js";
import { HOSTED_REFUSAL } from "../../http/http-effect.js";
import { wholeParam } from "../../sync/live-param.js";
import { bindLiveRead, liveRowsStatement, ownOrder } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

const NO_REPOSITORY_ID = 0;

export const repositoryPullRequestMovedRead = bindLiveRead(REPOSITORY_PULL_REQUEST_MOVED_READ, {
  scope: { of: LIVE_SCOPE.WORKSPACE, id: "workspaceId" },
  reads: [githubPullRequestMoveSync],
  topics: ({ userId, repositoryId }) => [
    [TOPIC.GITHUB_REPOSITORY, repositoryId],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ repositoryId, number }, reached) => ({
    moved: liveRowsStatement(
      REPOSITORY_PULL_REQUEST_MOVED_READ.parts.moved,
      {
        ordered: false,
        columns: {
          number: githubPullRequestMove.number,
          headSha: githubPullRequestMove.headSha,
        },
        instants: {
          movedAt: githubPullRequestMove.movedAt,
          overviewMovedAt: githubPullRequestMove.overviewMovedAt,
        },
      },
      (selection) =>
        ownOrder(
          queryBuilder
            .select(selection)
            .from(githubPullRequestMove)
            .where(
              and(
                eq(githubPullRequestMove.repositoryId, wholeParam(repositoryId)),
                eq(githubPullRequestMove.number, wholeParam(number)),
                reached,
              ),
            )
            .limit(1),
        ),
    ),
  }),
  serve: Effect.fnUntraced(function* ({ userId, workspaceId, repository, number }) {
    const read = yield* pullRequestNumberOf([number]);

    if (read === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

    const { repositoryId } = yield* reachedRepository(yield* memberDb(userId), {
      workspaceId,
      repository,
    });

    return { repositoryId: String(repositoryId ?? NO_REPOSITORY_ID) };
  }),
});
