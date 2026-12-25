import { Effect } from "effect";
import {
  overviewChecksRead,
  overviewConversationRead,
  overviewPullRequestRead,
} from "../agents/agent-pull-request-procedures.js";
import { githubReadRefusal } from "../agents/asked-pull-request.js";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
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

  return {
    pullRequest: signedIn.pullRequest.effect(function* ({ input, context }) {
      return publishedOf(yield* reachedPullRequest(context.db, input));
    }),
    action: signedIn.action.effect(function* ({ input, context }) {
      return yield* actionOn(context.db, input.query, input.body);
    }),
    viewed: signedIn.viewed.effect(function* ({ input, context }) {
      return yield* viewedOf(context.db, input);
    }),
    changes: signedIn.changes.effect(function* ({ input, context }) {
      return yield* changesOf(yield* reachedPullRequest(context.db, input));
    }),
    reviewOptions: signedIn.reviewOptions.effect(function* ({ input, context }) {
      const { bearer, access, subject } = yield* reachedRepository(context.db, input);

      return yield* githubReadRefusal(
        pullRequestReviewOptions(bearer, subject.repository).pipe(markRefusedToken(access)),
      ).pipe(
        Effect.flatMap((read) =>
          namedReviewOptions({ organizationId: subject.organizationId }, read),
        ),
      );
    }),
    overviewPullRequest: signedIn.overviewPullRequest.effect(function* ({ input, context }) {
      const reached = yield* reachedOverview(context.db, input);

      return yield* overviewOf(reached, context.db, overviewPullRequestRead);
    }),
    overviewChecks: signedIn.overviewChecks.effect(function* ({ input, context }) {
      const reached = yield* reachedOverview(context.db, input);

      return yield* overviewOf(reached, context.db, overviewChecksRead);
    }),
    overviewConversation: signedIn.overviewConversation.effect(function* ({ input, context }) {
      const { page, cursor, ...query } = input;
      const reached = yield* reachedOverview(context.db, query);
      const paging = page === undefined ? undefined : { page, cursor };

      return yield* overviewOf(reached, context.db, (bearer, subject, pullRequest, userId) =>
        overviewConversationRead(bearer, subject, pullRequest, userId, paging),
      );
    }),
    editHistory: signedIn.editHistory.effect(function* ({ input, context }) {
      const { subject: edited, ...query } = input;
      const { bearer, access, subject } = yield* reachedRepository(context.db, query);

      return yield* githubReadRefusal(
        pullRequestEditHistory(bearer, subject.repository, query.number, edited).pipe(
          markRefusedToken(access),
        ),
      );
    }),
  };
}
