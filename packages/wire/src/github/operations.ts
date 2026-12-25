import { Schema as EffectSchema } from "effect";
import { githubRepositoryFullNameSchema } from "../github-repository.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { taskFileQueryFields } from "../task-files/operations.js";
import {
  CODE_PATH_MAX_CHARS,
  taskFileAnswerSchema,
  taskSkillsAnswerSchema,
  taskSkillsQueryFields,
  taskTreeAnswerSchema,
} from "../task-files/task-files-wire.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import {
  githubConnectAnswerSchema,
  githubConnectClaimAnswerSchema,
  githubConnectClaimRequestSchema,
  githubConnectionSchema,
} from "./github-connection-wire.js";
import {
  GITHUB_REPOSITORIES_QUERY,
  githubRepositoriesAnswerSchema,
  githubRepositoryIssueAnswerSchema,
  githubRepositoryPullRequestAnswerSchema,
  workspaceTokenRepositoriesAnswerSchema,
} from "./github-repositories-wire.js";
import {
  workspaceAppRepositoriesRequestSchema,
  workspaceAppRepositoryRequestSchema,
  workspaceTokenRepositoriesRequestSchema,
  workspaceTokenRepositoryRequestSchema,
} from "./github-repository-requests.js";
import { GITHUB_PATH } from "./paths.js";
import { numberedQuerySchema, repositoryPlaceQuery } from "./repository-query.js";

const CLAIM_BODY_BYTES = 1_024;

const TOKEN_REPOSITORY_BODY_BYTES = 1_024;

const TOKEN_REPOSITORIES_BODY_BYTES = 256 * 1_024;

const APP_REPOSITORY_BODY_BYTES = TOKEN_REPOSITORY_BODY_BYTES;

const APP_REPOSITORIES_BODY_BYTES = 2 * 1_024 * 1_024;

export const GITHUB_REPOSITORY_TREE_RECURSIVE = "1";

const repositoriesQuerySchema = EffectSchema.Struct({
  [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID]: EffectSchema.optionalKey(workspaceIdSchema),
});

const tokenRepositoriesQuerySchema = EffectSchema.Struct({
  [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const repositoryFileQuerySchema = EffectSchema.Struct({
  ...repositoryPlaceQuery,
  ...taskFileQueryFields,
});

const repositoryTreeQuerySchema = EffectSchema.Struct({
  ...repositoryPlaceQuery,
  path: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS)),
  ),
  recursive: EffectSchema.optionalKey(EffectSchema.Literal(GITHUB_REPOSITORY_TREE_RECURSIVE)),
});

const repositorySkillsQuerySchema = EffectSchema.Struct({
  [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID]: workspaceIdSchema,
  [GITHUB_REPOSITORIES_QUERY.REPOSITORY]: EffectSchema.optionalKey(githubRepositoryFullNameSchema),
  ...taskSkillsQueryFields,
});

const SINCE = 36;

export const githubOperations = [
  mutation({
    name: "github.connect",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: GITHUB_PATH.CONNECT,
    input: undefined,
    output: githubConnectAnswerSchema,
  }),
  mutation({
    name: "github.claim",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: GITHUB_PATH.CONNECT_CLAIM,
    input: exactInput(githubConnectClaimRequestSchema),
    output: githubConnectClaimAnswerSchema,
    bodyCapBytes: CLAIM_BODY_BYTES,
  }),
  query({
    name: "github.connection",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: GITHUB_PATH.CONNECTION,
    output: githubConnectionSchema,
  }),
  mutation({
    name: "github.disconnect",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: GITHUB_PATH.DISCONNECT,
    input: undefined,
    output: githubConnectionSchema,
    refuses: [HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  query({
    name: "github.repositories",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: GITHUB_PATH.REPOSITORIES,
    input: repositoriesQuerySchema,
    output: githubRepositoriesAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "github.tokenRepositories",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: GITHUB_PATH.TOKEN_REPOSITORIES,
    input: tokenRepositoriesQuerySchema,
    output: workspaceTokenRepositoriesAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "github.setTokenRepository",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: GITHUB_PATH.TOKEN_REPOSITORIES,
    input: exactInput(workspaceTokenRepositoryRequestSchema),
    output: workspaceTokenRepositoriesAnswerSchema,
    bodyCapBytes: TOKEN_REPOSITORY_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
    ],
  }),
  mutation({
    name: "github.setTokenRepositories",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: GITHUB_PATH.TOKEN_REPOSITORIES_SET,
    input: exactInput(workspaceTokenRepositoriesRequestSchema),
    output: workspaceTokenRepositoriesAnswerSchema,
    bodyCapBytes: TOKEN_REPOSITORIES_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "github.setAppRepository",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: GITHUB_PATH.APP_REPOSITORIES,
    input: exactInput(workspaceAppRepositoryRequestSchema),
    output: githubRepositoriesAnswerSchema,
    bodyCapBytes: APP_REPOSITORY_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "github.setAppRepositories",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: GITHUB_PATH.APP_REPOSITORIES_SET,
    input: exactInput(workspaceAppRepositoriesRequestSchema),
    output: githubRepositoriesAnswerSchema,
    bodyCapBytes: APP_REPOSITORIES_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  query({
    name: "github.repositoryFile",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: GITHUB_PATH.REPOSITORY_FILE,
    input: repositoryFileQuerySchema,
    output: taskFileAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "github.repositoryTree",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: GITHUB_PATH.REPOSITORY_TREE,
    input: repositoryTreeQuerySchema,
    output: taskTreeAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "github.repositorySkills",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: GITHUB_PATH.REPOSITORY_SKILLS,
    input: repositorySkillsQuerySchema,
    output: taskSkillsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "github.repositoryPullRequest",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: GITHUB_PATH.REPOSITORY_PULL_REQUEST,
    input: numberedQuerySchema,
    output: githubRepositoryPullRequestAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "github.repositoryIssue",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: GITHUB_PATH.REPOSITORY_ISSUE,
    input: numberedQuerySchema,
    output: githubRepositoryIssueAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
