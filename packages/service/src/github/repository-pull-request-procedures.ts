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
      return publishedOf(yield* reachedPullRequest(context.userId, input));
    }),
    action: signedIn.action.effect(function* ({ input, context }) {
      return yield* actionOn(context.userId, input.query, input.body);
    }),
    viewed: signedIn.viewed.effect(function* ({ input, context }) {
      return yield* viewedOf(context.userId, input);
    }),
    changes: signedIn.changes.effect(function* ({ input, context }) {
      return yield* changesOf(yield* reachedPullRequest(context.userId, input));
    }),
    reviewOptions: signedIn.reviewOptions.effect(function* ({ input, context }) {
      const { bearer, access, subject } = yield* reachedRepository(context.userId, input);

      return yield* githubReadRefusal(
        pullRequestReviewOptions(bearer, subject.repository).pipe(markRefusedToken(access)),
      ).pipe(
        Effect.flatMap((read) =>
          namedReviewOptions({ organizationId: subject.organizationId }, read),
        ),
      );
    }),
    overviewPullRequest: signedIn.overviewPullRequest.effect(function* ({ input, context }) {
      const reached = yield* reachedOverview(context.userId, input);

      return yield* overviewOf(reached, context.userId, overviewPullRequestRead);
    }),
    overviewChecks: signedIn.overviewChecks.effect(function* ({ input, context }) {
      const reached = yield* reachedOverview(context.userId, input);

      return yield* overviewOf(reached, context.userId, overviewChecksRead);
    }),
    overviewConversation: signedIn.overviewConversation.effect(function* ({ input, context }) {
      const { page, cursor, ...query } = input;
      const reached = yield* reachedOverview(context.userId, query);
      const paging = page === undefined ? undefined : { page, cursor };

      return yield* overviewOf(reached, context.userId, (bearer, subject, pullRequest, userId) =>
        overviewConversationRead(bearer, subject, pullRequest, userId, paging),
      );
    }),
    editHistory: signedIn.editHistory.effect(function* ({ input, context }) {
      const { subject: edited, ...query } = input;
      const { bearer, access, subject } = yield* reachedRepository(context.userId, query);

      return yield* githubReadRefusal(
        pullRequestEditHistory(bearer, subject.repository, query.number, edited).pipe(
          markRefusedToken(access),
        ),
      );
    }),
  };
}
