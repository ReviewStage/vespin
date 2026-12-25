import { hostedOperations } from "@repo/features/contract";
import { Effect } from "effect";
import {
  overviewChecksRead,
  overviewConversationRead,
  overviewPullRequestRead,
} from "../agents/agent-pull-request-procedures.js";
import { githubReadRefusal } from "../agents/asked-pull-request.js";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { markRefusedToken } from "./github-app.js";
import { namedReviewOptions } from "./github-people.js";
import { pullRequestEditHistory, pullRequestReviewOptions } from "./pull-requests.js";
import {
  actionOn,
  changesOf,
  overviewOf,
  publishedOf,
  reachedOverview,
  reachedPullRequest,
  reachedRepository,
  viewedOf,
} from "./repository-pull-request.js";

export interface RepositoryPullRequestProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function repositoryPullRequestProcedures(seams: RepositoryPullRequestProcedureSeams) {
  const signedIn = hosted.pullRequests.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    pullRequest: handle(hostedOperations["pullRequests.pullRequest"], function* ({ input, db }) {
      return publishedOf(yield* reachedPullRequest(db, input));
    }),
    action: handle(hostedOperations["pullRequests.action"], function* ({ input, db }) {
      return yield* actionOn(db, input.query, input.body);
    }),
    viewed: handle(hostedOperations["pullRequests.viewed"], function* ({ input, db }) {
      return yield* viewedOf(db, input);
    }),
    changes: handle(hostedOperations["pullRequests.changes"], function* ({ input, db }) {
      return yield* changesOf(yield* reachedPullRequest(db, input));
    }),
    reviewOptions: handle(
      hostedOperations["pullRequests.reviewOptions"],
      function* ({ input, db }) {
        const { bearer, access, subject } = yield* reachedRepository(db, input);

        return yield* githubReadRefusal(
          pullRequestReviewOptions(bearer, subject.repository).pipe(markRefusedToken(access)),
        ).pipe(
          Effect.flatMap((read) =>
            namedReviewOptions({ organizationId: subject.organizationId }, read),
          ),
        );
      },
    ),
    overviewPullRequest: handle(
      hostedOperations["pullRequests.overviewPullRequest"],
      function* ({ input, db }) {
        const reached = yield* reachedOverview(db, input);

        return yield* overviewOf(reached, db, overviewPullRequestRead);
      },
    ),
    overviewChecks: handle(
      hostedOperations["pullRequests.overviewChecks"],
      function* ({ input, db }) {
        const reached = yield* reachedOverview(db, input);

        return yield* overviewOf(reached, db, overviewChecksRead);
      },
    ),
    overviewConversation: handle(
      hostedOperations["pullRequests.overviewConversation"],
      function* ({ input, db }) {
        const { page, cursor, ...query } = input;
        const reached = yield* reachedOverview(db, query);
        const paging = page === undefined ? undefined : { page, cursor };

        return yield* overviewOf(reached, db, (bearer, subject, pullRequest, userId) =>
          overviewConversationRead(bearer, subject, pullRequest, userId, paging),
        );
      },
    ),
    editHistory: handle(hostedOperations["pullRequests.editHistory"], function* ({ input, db }) {
      const { subject: edited, ...query } = input;
      const { bearer, access, subject } = yield* reachedRepository(db, query);

      return yield* githubReadRefusal(
        pullRequestEditHistory(bearer, subject.repository, query.number, edited).pipe(
          markRefusedToken(access),
        ),
      );
    }),
  });
}
