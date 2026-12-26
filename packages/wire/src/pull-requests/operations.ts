import { Schema as EffectSchema } from "effect";
import { numberedQuerySchema } from "../github/repository-query.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { PULL_REQUESTS_PATH } from "./paths.js";
import {
  agentChangesAnswerSchema,
  agentOverviewChecksAnswerSchema,
  agentOverviewConversationAnswerSchema,
  agentOverviewPullRequestAnswerSchema,
  agentPullRequestAnswerSchema,
  agentReviewOptionsAnswerSchema,
  CONVERSATION_CURSOR_MAX_CHARS,
  CONVERSATION_PAGE,
  OVERVIEW_BOUNDS,
  pullRequestEditHistoryAnswerSchema,
} from "./pull-request-wire.js";
import {
  PULL_REQUEST_ACTION_BODY_BYTES,
  pullRequestActionRequestSchema,
  pullRequestViewedAnswerSchema,
  pullRequestWriteAnswerSchema,
} from "./pull-request-write-wire.js";

const conversationQuerySchema = EffectSchema.Struct({
  ...numberedQuerySchema.fields,
  page: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(CONVERSATION_PAGE))),
  cursor: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(CONVERSATION_CURSOR_MAX_CHARS)),
  ),
});

const editHistoryQuerySchema = EffectSchema.Struct({
  ...numberedQuerySchema.fields,
  subject: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS),
  ),
});

const actionInput = exactInput(
  EffectSchema.Struct({
    params: EffectSchema.optionalKey(EffectSchema.Unknown),
    query: EffectSchema.StructWithRest(numberedQuerySchema, [
      EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown),
    ]),
    headers: EffectSchema.optionalKey(EffectSchema.Unknown),
    body: pullRequestActionRequestSchema,
  }),
);

const SINCE = 36;

export const pullRequestOperations = [
  query({
    name: "pullRequests.pullRequest",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: PULL_REQUESTS_PATH,
    input: numberedQuerySchema,
    output: agentPullRequestAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "pullRequests.changes",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${PULL_REQUESTS_PATH}/changes`,
    input: numberedQuerySchema,
    output: agentChangesAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  mutation({
    name: "pullRequests.action",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${PULL_REQUESTS_PATH}/action`,
    input: actionInput,
    output: pullRequestWriteAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: PULL_REQUEST_ACTION_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
    expose: {
      cli: {
        command: ["pr", "viewed"],
        description: "Mark files of a pull request viewed on GitHub as you, or unmark them",
        flagByInput: {
          "query.repository": CLI_INPUT.REPO,
          "query.number": CLI_INPUT.NUMBER,
          "body.path": {
            name: "path",
            description: "The file, by its path from the repository's root",
          },
        },
      },
    },
  }),
  query({
    name: "pullRequests.viewed",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${PULL_REQUESTS_PATH}/viewed`,
    input: numberedQuerySchema,
    output: pullRequestViewedAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "pullRequests.reviewOptions",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${PULL_REQUESTS_PATH}/review-options`,
    input: numberedQuerySchema,
    output: agentReviewOptionsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "pullRequests.overviewPullRequest",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${PULL_REQUESTS_PATH}/overview/pull-request`,
    input: numberedQuerySchema,
    output: agentOverviewPullRequestAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
    expose: {
      cli: {
        command: ["pr", "view"],
        description:
          "Read an agent's pull request, or any of a repository the workspace reaches: its overview, checks, conversation, or diff",
        flagByInput: {
          repository: CLI_INPUT.REPO,
          number: CLI_INPUT.NUMBER,
        },
      },
    },
  }),
  query({
    name: "pullRequests.overviewChecks",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${PULL_REQUESTS_PATH}/overview/checks`,
    input: numberedQuerySchema,
    output: agentOverviewChecksAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "pullRequests.overviewConversation",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${PULL_REQUESTS_PATH}/overview/conversation`,
    input: conversationQuerySchema,
    output: agentOverviewConversationAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "pullRequests.editHistory",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${PULL_REQUESTS_PATH}/edit-history`,
    input: editHistoryQuerySchema,
    output: pullRequestEditHistoryAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
] as const;
