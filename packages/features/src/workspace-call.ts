import { billingContract } from "./contract/billing.js";
import { githubContract } from "./contract/github.js";
import { workspaceEnvironmentContract } from "./contract/workspace-environment.js";
import { workspaceGithubContract } from "./contract/workspace-github.js";
import { workspaceInvitationsContract } from "./contract/workspace-invitations.js";
import { workspaceLinearContract } from "./contract/workspace-linear.js";
import { workspaceRulesContract } from "./contract/workspace-rules.js";
import { workspaceSandboxSetupContract } from "./contract/workspace-sandbox-setup.js";
import { workspaceSandboxSizeContract } from "./contract/workspace-sandbox-size.js";
import { workspaceSentryContract } from "./contract/workspace-sentry.js";
import { workspaceSlackBotContract } from "./contract/workspace-slack-bot.js";
import { workspacesContract } from "./contract/workspaces.js";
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
  workspaces: workspacesContract,
  workspaceInvitations: workspaceInvitationsContract,
  workspaceEnvironment: workspaceEnvironmentContract,
  workspaceRules: workspaceRulesContract,
  workspaceSandboxSetup: workspaceSandboxSetupContract,
  workspaceSandboxSize: workspaceSandboxSizeContract,
  billing: billingContract,
  workspaceGithub: workspaceGithubContract,
  workspaceLinear: workspaceLinearContract,
  workspaceSentry: workspaceSentryContract,
  workspaceSlackBot: workspaceSlackBotContract,
  tokenRepositories: githubContract.tokenRepositories,
  setTokenRepository: githubContract.setTokenRepository,
  setAppRepository: githubContract.setAppRepository,
};

export const WORKSPACE_CALL_FAILURE = failureSetOf(WORKSPACE_CALLS, { as: WORKSPACE_RENAMES });

export type WorkspaceCallFailure =
  (typeof WORKSPACE_CALL_FAILURE)[keyof typeof WORKSPACE_CALL_FAILURE];
