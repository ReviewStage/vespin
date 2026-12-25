import { operationsContract } from "./contract/operations.js";
import { workspaceLinearContract } from "./contract/workspace-linear.js";
import { workspaceSentryContract } from "./contract/workspace-sentry.js";
import { failureSetOf } from "./hosted-failure.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

export const WORKSPACE_RENAMES = {
  [HOSTED_API_ERROR.WORKSPACE_SLUG_MALFORMED]: "slug-malformed",
  [HOSTED_API_ERROR.WORKSPACE_SLUG_RESERVED]: "slug-reserved",
  [HOSTED_API_ERROR.WORKSPACE_SLUG_TAKEN]: "slug-taken",
  [HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE]: "unanswered",
  [HOSTED_API_ERROR.GITHUB_UNANSWERED]: "unanswered",
} as const;

const WORKSPACE_CALLS = {
  workspaces: operationsContract.workspaces,
  workspaceInvitations: operationsContract.workspaceInvitations,
  workspaceEnvironment: operationsContract.workspaceEnvironment,
  workspaceSandboxSetup: operationsContract.workspaceSandboxSetup,
  workspaceSandboxSize: operationsContract.workspaceSandboxSize,
  billing: operationsContract.billing,
  workspaceGithub: operationsContract.workspaceGithub,
  workspaceLinear: workspaceLinearContract,
  workspaceSentry: workspaceSentryContract,
  workspaceSlackBot: operationsContract.workspaceSlackBot,
  tokenRepositories: operationsContract.github.tokenRepositories,
  setTokenRepositories: operationsContract.github.setTokenRepositories,
  setAppRepositories: operationsContract.github.setAppRepositories,
};

export const WORKSPACE_CALL_FAILURE = failureSetOf(WORKSPACE_CALLS, { as: WORKSPACE_RENAMES });

export type WorkspaceCallFailure =
  (typeof WORKSPACE_CALL_FAILURE)[keyof typeof WORKSPACE_CALL_FAILURE];
