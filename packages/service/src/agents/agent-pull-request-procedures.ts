import { type Agent, hasRepository } from "@repo/database/models/agent-store";
import {
  type AgentPullRequest,
  PULL_REQUEST_STATE,
  type PullRequestMerging,
} from "@repo/features/agent-wire";
import {
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
  type PullRequestActionRequest,
  type PullRequestViewedAnswer,
} from "@repo/features/pull-request-write-wire";
import { Effect, Option } from "effect";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_PULL_REQUEST_ACTION,
} from "../events/server-events.js";
import type { ConversationPaging } from "../github/conversation-pages.js";
import type { GitHubBearer } from "../github/github-app.js";
import {
  namedOverviewConversation,
  namedOverviewPullRequest,
  namedPendingReview,
} from "../github/github-people.js";
import { logGitHubReadFailure } from "../github/github-refusal.js";
import { pullRequestMerging } from "../github/pull-request-merging.js";
import {
  addLineComment,
  commentOnPullRequest,
  deletePendingComment,
  discardPendingReview,
  editPendingComment,
  type GitHubWriteFailure,
  mergePullRequest,
  mergePullRequestPastRules,
  pullRequestNodeId,
  pullRequestViewedStates,
  reactOnPullRequest,
  replyToReviewThread,
  setAutoMerge,
  setFileViewed,
  setLabeled,
  setPullRequestDescription,
  setPullRequestDraft,
  setPullRequestOpen,
  setPullRequestTitle,
  setReviewRequested,
  setReviewThreadResolved,
  submitPullRequestReview,
  takeOutOfMergeQueue,
  tickTask,
} from "../github/pull-request-writes.js";
import {
  GRAPHQL_REACTION_OF,
  NO_VIEWER_RIGHTS,
  type OverviewPull,
  type PullRequestReadFailure,
  pullRequestChecks,
  pullRequestConversation,
  pullRequestDeployments,
  pullRequestOverview,
  viewerPendingReviewOf,
  viewerReactionsOf,
  viewerRightsOf,
} from "../github/pull-requests.js";
import { HOSTED_REFUSAL, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { reachedAgentById } from "./agent-reach.js";
import {
  askedPublished,
  forgetPublished,
  githubReadRefusal,
  type PullRequestSubject,
  pullRequestNumberOf,
} from "./asked-pull-request.js";
import {
  agentPullRequestReach,
  instancePublishedCache,
  type PublishedCache,
  type PublishedReach,
} from "./coder-host/published.js";
import {
  type MemberPullRequest,
  type MemberWritten,
  memberPullRequestWrite,
  memberReadToken,
  writeAnswerOf,
} from "./pull-request-write.js";

export interface AgentPullRequestProcedureSeams extends PublishedReach {
  resolveUserId: UserIdResolver;
}

const numberNamed = (number: string | undefined) =>
  pullRequestNumberOf(number === undefined ? [] : [number]);

export const askedOfAgent = (
  published: Effect.Effect<PublishedCache>,
  userId: string,
  agent: Agent,
  number: number | undefined,
) => Effect.flatMap(published, (kept) => askedPublished(kept, userId, agent, number));

const reachedAndAsked = /* @__PURE__ */ Effect.fnUntraced(function* (
  published: Effect.Effect<PublishedCache>,
  userId: string,
  id: string,
  named: string | undefined,
) {
  const { agent } = yield* reachedAgentById(userId, id);
  const number = yield* numberNamed(named);
  const { pullRequest } = yield* askedOfAgent(published, userId, agent, number);

  return { agent, pullRequest };
});

export type OverviewSubject = Pick<AgentPullRequest, "number" | "state" | "url"> & {
  readonly read?: OverviewPull;
};

export type OverviewRead<A, R> = (
  bearer: GitHubBearer,
  subject: PullRequestSubject,
  pullRequest: OverviewSubject,
  userId: string,
) => Effect.Effect<A | null, PullRequestReadFailure, R>;

export const overviewPart = <A, R>(
  agent: Agent,
  pullRequest: AgentPullRequest | null,
  userId: string,
  read: OverviewRead<A, R>,
) =>
  Effect.gen(function* () {
    if (pullRequest === null || !hasRepository(agent)) return { pullRequest: null };

    const part = yield* Effect.gen(function* () {
      const { bearer } = yield* agentPullRequestReach(userId, agent);

      return yield* read(bearer, agent, pullRequest, userId);
    }).pipe(githubReadRefusal);

    return { pullRequest: part };
  });

function stackable(pullRequest: OverviewSubject): boolean {
  return (
    pullRequest.state === PULL_REQUEST_STATE.OPEN || pullRequest.state === PULL_REQUEST_STATE.DRAFT
  );
}

const mergingOrNone = (bearer: GitHubBearer, repository: string, number: number) =>
  pullRequestMerging(bearer, repository, number).pipe(
    Effect.catch((failure) =>
      Effect.as(logGitHubReadFailure(failure), Option.none<PullRequestMerging>()),
    ),
  );

const memberRights = (userId: string, repository: string, number: number) =>
  Effect.flatMap(memberReadToken(userId), (bearer) =>
    bearer === undefined
      ? Effect.succeed(NO_VIEWER_RIGHTS)
      : viewerRightsOf(bearer, repository, number),
  );

export const overviewPullRequestRead = (
  bearer: GitHubBearer,
  subject: PullRequestSubject,
  pullRequest: OverviewSubject,
  userId: string,
) =>
  Effect.gen(function* () {
    const { repository } = subject;

    const stacked = stackable(pullRequest);

    const [read, apart, rights] = yield* Effect.all(
      [
        pullRequestOverview(bearer, repository, pullRequest.number, stacked, pullRequest.read),
        stacked ? Effect.succeed(undefined) : mergingOrNone(bearer, repository, pullRequest.number),
        memberRights(userId, repository, pullRequest.number),
      ],
      { concurrency: "unbounded" },
    );

    if (Option.isNone(read)) return null;
    const { overview } = read.value;

    const merging =
      read.value.merging ?? apart ?? (yield* mergingOrNone(bearer, repository, pullRequest.number));

    const named = { ...(yield* namedOverviewPullRequest(subject, overview)), ...rights };

    return Option.isNone(merging) ? named : { ...named, merging: merging.value };
  });

export const overviewChecksRead = (
  bearer: GitHubBearer,
  subject: PullRequestSubject,
  pullRequest: OverviewSubject,
) =>
  Effect.map(
    Effect.all(
      [
        pullRequestChecks(bearer, subject.repository, pullRequest.number),
        pullRequestDeployments(bearer, subject.repository, pullRequest.number),
      ],
      { concurrency: "unbounded" },
    ),
    ([checks, deployments]) => ({ checks, deployments }),
  );

const memberReactions = (userId: string, repository: string, number: number) =>
  Effect.flatMap(memberReadToken(userId), (bearer) =>
    bearer === undefined
      ? Effect.succeed(undefined)
      : viewerReactionsOf(bearer, repository, number),
  );

const memberPendingReview = (userId: string, repository: string, number: number) =>
  Effect.flatMap(memberReadToken(userId), (bearer) =>
    bearer === undefined ? Effect.succeed(null) : viewerPendingReviewOf(bearer, repository, number),
  );

export const overviewConversationRead = (
  bearer: GitHubBearer,
  subject: PullRequestSubject,
  pullRequest: OverviewSubject,
  userId: string,
  paging?: ConversationPaging,
) =>
  Effect.map(
    Effect.all(
      [
        Effect.flatMap(
          pullRequestConversation(
            bearer,
            subject.repository,
            pullRequest,
            memberReactions(userId, subject.repository, pullRequest.number),
            paging,
          ),
          (read) => namedOverviewConversation(subject, pullRequest.number, read),
        ),
        Effect.flatMap(
          memberPendingReview(userId, subject.repository, pullRequest.number),
          (pending) => namedPendingReview(subject, pullRequest.number, pending),
        ),
      ],
      { concurrency: "unbounded" },
    ),
    ([conversation, pendingReview]) => ({ ...conversation, pendingReview }),
  );

type RestActionRequest = Extract<
  PullRequestActionRequest,
  {
    readonly action:
      | typeof PULL_REQUEST_ACTION.REQUEST_REVIEW
      | typeof PULL_REQUEST_ACTION.REMOVE_REVIEW_REQUEST
      | typeof PULL_REQUEST_ACTION.ADD_LABEL
      | typeof PULL_REQUEST_ACTION.REMOVE_LABEL;
  }
>;

function writeOf(
  request: Exclude<PullRequestActionRequest, RestActionRequest>,
  bearer: GitHubBearer,
  id: string,
): Effect.Effect<void, GitHubWriteFailure> {
  switch (request.action) {
    case PULL_REQUEST_ACTION.READY_FOR_REVIEW:
      return setPullRequestDraft(bearer, id, false);
    case PULL_REQUEST_ACTION.CONVERT_TO_DRAFT:
      return setPullRequestDraft(bearer, id, true);
    case PULL_REQUEST_ACTION.MERGE:
      return mergePullRequest(bearer, id, request.method, request.headSha);
    case PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE:
      return setAutoMerge(bearer, id, { method: request.method, headSha: request.headSha });
    case PULL_REQUEST_ACTION.DISABLE_AUTO_MERGE:
      return setAutoMerge(bearer, id, undefined);
    case PULL_REQUEST_ACTION.DEQUEUE:
      return takeOutOfMergeQueue(bearer, id);
    case PULL_REQUEST_ACTION.CLOSE:
      return setPullRequestOpen(bearer, id, false);
    case PULL_REQUEST_ACTION.REOPEN:
      return setPullRequestOpen(bearer, id, true);
    case PULL_REQUEST_ACTION.EDIT_TITLE:
      return setPullRequestTitle(bearer, id, request.title);
    case PULL_REQUEST_ACTION.EDIT_DESCRIPTION:
      return setPullRequestDescription(bearer, id, request);
    case PULL_REQUEST_ACTION.SUBMIT_REVIEW:
      return submitPullRequestReview(bearer, id, request);
    case PULL_REQUEST_ACTION.REPLY_TO_THREAD:
      return replyToReviewThread(bearer, id, request);
    case PULL_REQUEST_ACTION.RESOLVE_THREAD:
    case PULL_REQUEST_ACTION.UNRESOLVE_THREAD:
      return setReviewThreadResolved(
        bearer,
        id,
        request.threadId,
        request.action === PULL_REQUEST_ACTION.RESOLVE_THREAD,
      );
    case PULL_REQUEST_ACTION.COMMENT:
      return commentOnPullRequest(bearer, id, request.body);
    case PULL_REQUEST_ACTION.ADD_REACTION:
    case PULL_REQUEST_ACTION.REMOVE_REACTION:
      return reactOnPullRequest(bearer, id, {
        subject: request.subject,
        content: GRAPHQL_REACTION_OF[request.content],
        add: request.action === PULL_REQUEST_ACTION.ADD_REACTION,
      });
    case PULL_REQUEST_ACTION.ADD_REVIEW_COMMENT: {
      const { action: _action, ...comment } = request;

      return addLineComment(bearer, id, comment);
    }

    case PULL_REQUEST_ACTION.DISCARD_REVIEW:
      return discardPendingReview(bearer, id);
    case PULL_REQUEST_ACTION.EDIT_REVIEW_COMMENT:
      return editPendingComment(bearer, id, request);
    case PULL_REQUEST_ACTION.DELETE_REVIEW_COMMENT:
      return deletePendingComment(bearer, id, request.commentId);
    case PULL_REQUEST_ACTION.MARK_FILE_VIEWED:
    case PULL_REQUEST_ACTION.UNMARK_FILE_VIEWED:
      return setFileViewed(
        bearer,
        id,
        request.path,
        request.action === PULL_REQUEST_ACTION.MARK_FILE_VIEWED,
      );
    case PULL_REQUEST_ACTION.TICK_TASK:
      return tickTask(bearer, id, request);
  }
}

function countedAction(request: PullRequestActionRequest) {
  switch (request.action) {
    case PULL_REQUEST_ACTION.MERGE:
      return SERVER_PULL_REQUEST_ACTION.MERGE;
    case PULL_REQUEST_ACTION.SUBMIT_REVIEW:
      return SERVER_PULL_REQUEST_ACTION.REVIEW;
    case PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE:
      return SERVER_PULL_REQUEST_ACTION.AUTO_MERGE;
    case PULL_REQUEST_ACTION.CLOSE:
      return SERVER_PULL_REQUEST_ACTION.CLOSE;
    default:
      return undefined;
  }
}

export function actionWrite(
  request: PullRequestActionRequest,
): (pullRequest: MemberPullRequest) => Effect.Effect<void, GitHubWriteFailure> {
  return ({ bearer, repository, number }) => {
    switch (request.action) {
      case PULL_REQUEST_ACTION.REQUEST_REVIEW:
      case PULL_REQUEST_ACTION.REMOVE_REVIEW_REQUEST:
        return setReviewRequested(
          bearer,
          repository,
          number,
          request.reviewer,
          request.action === PULL_REQUEST_ACTION.REQUEST_REVIEW,
        );
      case PULL_REQUEST_ACTION.ADD_LABEL:
      case PULL_REQUEST_ACTION.REMOVE_LABEL:
        return setLabeled(
          bearer,
          repository,
          number,
          request.label,
          request.action === PULL_REQUEST_ACTION.ADD_LABEL,
        );
      case PULL_REQUEST_ACTION.MERGE:
        if (request.bypass === true) {
          return mergePullRequestPastRules(
            bearer,
            repository,
            number,
            request.method,
            request.headSha,
          );
        }

        return Effect.flatMap(pullRequestNodeId(bearer, repository, number), (id) =>
          writeOf(request, bearer, id),
        );
      default:
        return Effect.flatMap(pullRequestNodeId(bearer, repository, number), (id) =>
          writeOf(request, bearer, id),
        );
    }
  };
}

export const agentPullRequestAction = /* @__PURE__ */ Effect.fnUntraced(function* (
  published: Effect.Effect<PublishedCache>,
  userId: string,
  agent: Agent,
  number: number | undefined,
  request: PullRequestActionRequest,
) {
  const { pullRequest } = yield* askedOfAgent(published, userId, agent, number);

  return yield* actionOnAgentPullRequest(published, userId, agent, pullRequest, request);
});

export const actionOnAgentPullRequest = /* @__PURE__ */ Effect.fnUntraced(function* (
  published: Effect.Effect<PublishedCache>,
  userId: string,
  agent: Agent,
  pullRequest: AgentPullRequest | null,
  request: PullRequestActionRequest,
) {
  if (pullRequest === null || !hasRepository(agent)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const written = yield* memberPullRequestWrite(
    userId,
    agent,
    pullRequest.number,
    actionWrite(request),
  ).pipe(
    Effect.ensuring(Effect.flatMap(published, (kept) => forgetPublished(kept, userId, agent.id))),
  );

  yield* countedWrite(userId, agent.organizationId, request, written);

  return writeAnswerOf(written);
});

export const countedWrite = (
  userId: string,
  workspaceId: string,
  request: PullRequestActionRequest,
  written: { readonly outcome: string },
) => {
  const counted = countedAction(request);

  return counted === undefined || written.outcome !== PULL_REQUEST_WRITE_OUTCOME.DONE
    ? Effect.void
    : recordServerEvent(
        SERVER_EVENT.PULL_REQUEST_ACTION,
        { userId, workspaceId },
        { action: counted },
      );
};

export const viewedRead = (member: MemberPullRequest) =>
  pullRequestViewedStates(member.bearer, member.repository, member.number);

export function viewedAnswerOf(
  read: MemberWritten<Effect.Success<ReturnType<typeof viewedRead>>>,
): PullRequestViewedAnswer {
  return read.outcome === PULL_REQUEST_WRITE_OUTCOME.DONE
    ? { outcome: read.outcome, files: read.value }
    : read;
}

const NONE_VIEWED: PullRequestViewedAnswer = {
  outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
  files: [],
};

export const viewedOfAgent = (
  userId: string,
  agent: Agent,
  pullRequest: AgentPullRequest | null,
) =>
  pullRequest === null || !hasRepository(agent)
    ? Effect.succeed(NONE_VIEWED)
    : Effect.map(
        memberPullRequestWrite(userId, agent, pullRequest.number, viewedRead),
        viewedAnswerOf,
      );

export function agentPullRequestProcedures(seams: AgentPullRequestProcedureSeams) {
  const published = seams.published ?? instancePublishedCache();
  const signedIn = hosted.agentPullRequests.use(accountMiddleware(seams.resolveUserId));

  return {
    pullRequest: signedIn.pullRequest.effect(function* ({ input, context }) {
      const { agent } = yield* reachedAgentById(context.userId, input.id);
      const number = yield* numberNamed(input.number);

      return yield* askedPublished(yield* published, context.userId, agent, number);
    }),
    action: signedIn.action.effect(function* ({ input, context }) {
      const { agent } = yield* reachedAgentById(context.userId, input.params.id);
      const number = yield* numberNamed(input.query?.number);

      return yield* agentPullRequestAction(published, context.userId, agent, number, input.body);
    }),
    viewed: signedIn.viewed.effect(function* ({ input, context }) {
      const { agent, pullRequest } = yield* reachedAndAsked(
        published,
        context.userId,
        input.id,
        input.number,
      );

      return yield* viewedOfAgent(context.userId, agent, pullRequest);
    }),
    overviewPullRequest: signedIn.overviewPullRequest.effect(function* ({ input, context }) {
      const { agent, pullRequest } = yield* reachedAndAsked(
        published,
        context.userId,
        input.id,
        input.number,
      );

      return yield* overviewPart(agent, pullRequest, context.userId, overviewPullRequestRead);
    }),
    overviewChecks: signedIn.overviewChecks.effect(function* ({ input, context }) {
      const { agent, pullRequest } = yield* reachedAndAsked(
        published,
        context.userId,
        input.id,
        input.number,
      );

      return yield* overviewPart(agent, pullRequest, context.userId, overviewChecksRead);
    }),
    overviewConversation: signedIn.overviewConversation.effect(function* ({ input, context }) {
      const { agent, pullRequest } = yield* reachedAndAsked(
        published,
        context.userId,
        input.id,
        input.number,
      );

      return yield* overviewPart(agent, pullRequest, context.userId, overviewConversationRead);
    }),
  };
}
