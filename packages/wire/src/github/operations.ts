import { Schema as EffectSchema } from "effect";
import { githubRepositoryFullNameSchema } from "../github-repository.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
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
    expose: {
      cli: {
        command: ["github", "status"],
        description: "Say whether your GitHub account is connected to Vespin, and as whom",
        flagByInput: {},
      },
      memberTool: {
        name: "read_github_connection",
        description:
          "Read whether the member you act for has connected their GitHub account to Vespin, which pull request changes on GitHub are made as, and their GitHub login where it is. Connecting needs a browser: a person connects it from Vespin's Settings. Never answers a token.",
      },
    },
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
    expose: {
      cli: {
        command: ["repo", "list"],
        description:
          "List the GitHub repositories you can choose for a task in the workspace, and how each is reached",
        flagByInput: {},
      },
      memberTool: {
        name: "list_repositories",
        description:
          "List the GitHub repositories the member can choose for a task in a workspace, as the repository chip lists them: whether a GitHub installation is connected to the workspace (installed), its installations, the link a person opens to install Vespin's GitHub App (installationUrl), and the repositories, the most recently updated first, each with its full name, default branch, whether it is private, and how it is reached (access: app for the workspace's installation, token for one a member added on their own GitHub token that the member's token may push to); beside them, addable, those the member's own token may push to that neither lists, which set_token_repository adds; and tokenRepositories, every repository members added on their tokens, each with who added it, when, and whether the member may remove it. The token itself is never answered.",
      },
    },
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
    expose: {
      cli: {
        command: ["repo", "add"],
        description:
          "Add a repository to the workspace on your own GitHub token, where the installation does not reach it",
        flagByInput: {
          repository: CLI_INPUT.REPOSITORY,
        },
      },
      memberTool: {
        name: "set_token_repository",
        description:
          "Add a GitHub repository to a workspace on the member's own GitHub token, as Add repository in Settings › Integrations › GitHub does, so its tasks and agents may work in it where the workspace's installation does not reach it; or remove one, which its adder or a workspace owner or admin may. An add is refused where the member's token may not push to the repository or they saved none; one the workspace's installation reaches is left as it stands, since the installation wins. A removal leaves the workspace's tasks as they stand.",
      },
    },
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
    expose: {
      cli: {
        command: ["repo", "cat"],
        description:
          "Print a file of a repository as GitHub holds it, at the default branch's head or a commit",
        flagByInput: {
          repository: CLI_INPUT.REPOSITORY,
          path: { name: "path", description: "The file's path from the repository's root" },
          ref: {
            name: "commit",
            description:
              "Read at this commit, by its full SHA, rather than the default branch's head",
          },
        },
      },
      memberTool: {
        name: "read_repository_file",
        description:
          "Read a file of a GitHub repository by the file's path, the repository named by its full name in a workspace that reaches it, or by a task the member can open, as its File tab shows it: read through the workspace's installation, or the member's own token for a repository added on it, at the branch or commit you name, never from an agent's sandbox, which may hold work not pushed yet. It reads up to 500 lines a call, each cut at 400 characters; pass firstLine to read further. A file that may hold a secret, is too large, or is not text is refused. list_repository_folder lists a folder.",
      },
    },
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
    expose: {
      cli: {
        command: ["repo", "ls"],
        description:
          "List a folder of a repository as GitHub holds it at the default branch's head",
        flagByInput: {
          repository: CLI_INPUT.REPOSITORY,
          path: {
            name: "path",
            description: "The folder's path from the repository's root; the root where left out",
          },
          recursive: {
            name: "recursive",
            description: "List everything under the folder, each by its path from it",
          },
        },
      },
      memberTool: {
        name: "list_repository_folder",
        description:
          "List a folder of a GitHub repository, named by its full name in a workspace that reaches it, or by a task the member can open, as the tree beside its File tab lists it, at the branch or commit you name. read_repository_file reads a file it lists.",
      },
    },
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
    expose: {
      cli: {
        command: ["repo", "skills"],
        description:
          "List the skills an agent may load by name: the repository's, then your installed ones",
        flagByInput: {
          repository: CLI_INPUT.REPOSITORY,
        },
      },
      memberTool: {
        name: "list_repository_skills",
        description:
          "List the skills a developer may choose by name for an agent in a workspace, as the composer's / list offers them: the repository's, where you name one, as its default branch holds them on GitHub, then the member's enabled installed skills, the workspace's and then their own, a name an earlier source holds left out.",
      },
    },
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
    expose: {
      memberTool: {
        name: "read_github_issue",
        description:
          "Read the title, page, and state of an issue or a pull request of a GitHub repository the workspace reaches, by its full name and the number, as a link to it draws: GitHub numbers issues and pull requests of a repository in one series, so a number names one or the other. With repository, workspace may be left out: the repository finds whichever of the member's workspaces holds it, and where more than one does, the call is refused naming them, to name one by its slug.",
      },
    },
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
    expose: {
      cli: {
        command: ["repo", "issue"],
        description: "Print the title, state, and link of an issue or pull request of a repository",
        flagByInput: {
          repository: CLI_INPUT.REPOSITORY,
          number: { name: "number", description: "The issue's or pull request's number" },
        },
      },
    },
  }),
] as const;
