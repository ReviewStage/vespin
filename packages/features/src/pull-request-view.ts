import { Schema as EffectSchema } from "effect";
import { agentGitHubImageParamsSchema, PULL_REQUEST_PART } from "./agent-view.js";
import { OVERVIEW_BOUNDS } from "./agent-wire.js";
import { operationsContract } from "./contract/operations.js";
import {
  githubPullRequestNumberSchema,
  githubRepositoryFullNameSchema,
} from "./github-repositories-wire.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { pullRequestActionRequestSchema } from "./pull-request-write-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

export const REPOSITORY_PULL_REQUEST_CALL_FAILURE = failureSetOf({
  pullRequests: operationsContract.pullRequests,
});

const repositoryPlaceFields = {
  workspaceId: workspaceIdSchema,
  repository: githubRepositoryFullNameSchema,
};

export const repositoryPullRequestParamsSchema = EffectSchema.Struct({
  ...repositoryPlaceFields,
  number: githubPullRequestNumberSchema,
});

export type RepositoryPullRequestParams = typeof repositoryPullRequestParamsSchema.Type;

export const repositoryEditHistoryParamsSchema = EffectSchema.Struct({
  ...repositoryPullRequestParamsSchema.fields,
  subject: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS),
  ),
});

export type RepositoryEditHistoryParams = typeof repositoryEditHistoryParamsSchema.Type;

export const repositoryPullRequestPartParamsSchema = EffectSchema.Struct({
  part: EffectSchema.Literals(Object.values(PULL_REQUEST_PART)),
  ...repositoryPullRequestParamsSchema.fields,
});

export type RepositoryPullRequestPartParams = typeof repositoryPullRequestPartParamsSchema.Type;

export const repositoryConversationOlderParamsSchema = EffectSchema.Struct({
  ...repositoryPullRequestParamsSchema.fields,
  before: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS),
  ),
});

export type RepositoryConversationOlderParams = typeof repositoryConversationOlderParamsSchema.Type;

export const repositoryPullRequestActionParamsSchema = EffectSchema.Struct({
  ...repositoryPullRequestParamsSchema.fields,
  request: pullRequestActionRequestSchema,
});

export const repositoryGitHubImageParamsSchema = EffectSchema.Struct({
  ...repositoryPlaceFields,
  src: agentGitHubImageParamsSchema.fields.src,
});

const repositoryPullRequestAnswerViewSchema = answerView(
  operationsContract.pullRequests.pullRequest,
);

export type RepositoryPullRequestAnswerView = typeof repositoryPullRequestAnswerViewSchema.Type;

export const repositoryChangesAnswerViewSchema = answerView(
  operationsContract.pullRequests.changes,
);

export type RepositoryChangesAnswerView = typeof repositoryChangesAnswerViewSchema.Type;

const repositoryOverviewPullRequestAnswerViewSchema = answerView(
  operationsContract.pullRequests.overviewPullRequest,
);

export type RepositoryOverviewPullRequestAnswerView =
  typeof repositoryOverviewPullRequestAnswerViewSchema.Type;

const repositoryOverviewChecksAnswerViewSchema = answerView(
  operationsContract.pullRequests.overviewChecks,
);

export type RepositoryOverviewChecksAnswerView =
  typeof repositoryOverviewChecksAnswerViewSchema.Type;

const repositoryOverviewConversationAnswerViewSchema = answerView(
  operationsContract.pullRequests.overviewConversation,
);

export type RepositoryOverviewConversationAnswerView =
  typeof repositoryOverviewConversationAnswerViewSchema.Type;

export const repositoryConversationOlderAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ landed: EffectSchema.Boolean }),
  EffectSchema.Struct({
    failure: EffectSchema.Literals(Object.values(REPOSITORY_PULL_REQUEST_CALL_FAILURE)),
  }),
]);

export type RepositoryConversationOlderAnswer = typeof repositoryConversationOlderAnswerSchema.Type;

export const repositoryEditHistoryAnswerViewSchema = answerView(
  operationsContract.pullRequests.editHistory,
);

export type RepositoryEditHistoryAnswerView = typeof repositoryEditHistoryAnswerViewSchema.Type;

const repositoryReviewOptionsAnswerViewSchema = answerView(
  operationsContract.pullRequests.reviewOptions,
);

export type RepositoryReviewOptionsAnswerView = typeof repositoryReviewOptionsAnswerViewSchema.Type;

export const repositoryPullRequestWriteAnswerViewSchema = answerView(
  operationsContract.pullRequests.action,
);

export type RepositoryPullRequestWriteAnswerView =
  typeof repositoryPullRequestWriteAnswerViewSchema.Type;

const repositoryPullRequestViewedAnswerViewSchema = answerView(
  operationsContract.pullRequests.viewed,
);

export type RepositoryPullRequestViewedAnswerView =
  typeof repositoryPullRequestViewedAnswerViewSchema.Type;
