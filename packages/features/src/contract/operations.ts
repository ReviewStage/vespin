import { accountOperations } from "@repo/wire/account";
import { adminOperations } from "@repo/wire/admin";
import { agentBrowserTabOperations } from "@repo/wire/agent-browser-tabs";
import { agentEnvironmentOperations } from "@repo/wire/agent-environment";
import { agentFollowerOperations } from "@repo/wire/agent-followers";
import { agentPageOperations } from "@repo/wire/agent-pages";
import { agentPortOperations } from "@repo/wire/agent-ports";
import { agentPullRequestOperations } from "@repo/wire/agent-pull-requests";
import { agentViewerOperations } from "@repo/wire/agent-viewers";
import { agentOperations } from "@repo/wire/agents";
import { automationOperations } from "@repo/wire/automations";
import { billingOperations } from "@repo/wire/billing";
import { customMcpServerOperations } from "@repo/wire/custom-mcp-servers";
import { descriptionCommentOperations } from "@repo/wire/description-comments";
import { deviceAgentOperations } from "@repo/wire/device-agents";
import { dictationOperations } from "@repo/wire/dictation";
import { eventOperations } from "@repo/wire/events";
import { githubOperations } from "@repo/wire/github";
import { githubTokenOperations } from "@repo/wire/github-token";
import { hostOperations } from "@repo/wire/hosts";
import { inboxOperations } from "@repo/wire/inbox";
import { installedSkillOperations } from "@repo/wire/installed-skills";
import { integrationOperations } from "@repo/wire/integrations";
import { laterOperations } from "@repo/wire/later";
import { linkPreviewOperations } from "@repo/wire/link-previews";
import { liveActivityOperations } from "@repo/wire/live-activities";
import { machineCommandOperations } from "@repo/wire/machine-commands";
import { managerMemberOperations } from "@repo/wire/manager-members";
import { mcpClientOperations } from "@repo/wire/mcp-clients";
import { mediaCommentOperations } from "@repo/wire/media-comments";
import { messageOperations } from "@repo/wire/messages";
import { modelOperations } from "@repo/wire/models";
import {
  defineOperations,
  type OperationContract,
  type OperationTable,
  toContract,
} from "@repo/wire/operation";
import { pageCommentOperations } from "@repo/wire/page-comments";
import { pullRequestChapterOperations } from "@repo/wire/pull-request-chapters";
import { pullRequestOperations } from "@repo/wire/pull-requests";
import { pushDeviceOperations } from "@repo/wire/push-devices";
import { repositoryPinOperations } from "@repo/wire/repository-pins";
import { sentOperations } from "@repo/wire/sent";
import { slackConfigTokenOperations } from "@repo/wire/slack-config-token";
import { slackManagerAppOperations } from "@repo/wire/slack-manager-app";
import { slackMemberTokenOperations } from "@repo/wire/slack-member-token";
import { supportAccessOperations } from "@repo/wire/support-access";
import { taskFileOperations } from "@repo/wire/task-files";
import { taskFollowerOperations } from "@repo/wire/task-followers";
import { taskSectionOperations } from "@repo/wire/task-sections";
import { taskOperations } from "@repo/wire/tasks";
import { voiceOperations } from "@repo/wire/voice";
import { workspaceEnvironmentOperations } from "@repo/wire/workspace-environment";
import { workspaceGithubOperations } from "@repo/wire/workspace-github";
import { workspaceInvitationOperations } from "@repo/wire/workspace-invitations";
import { workspaceLinearOperations } from "@repo/wire/workspace-linear";
import { workspaceSandboxSetupOperations } from "@repo/wire/workspace-sandbox-setup";
import { workspaceSandboxSizeOperations } from "@repo/wire/workspace-sandbox-size";
import { workspaceSentryOperations } from "@repo/wire/workspace-sentry";
import { workspaceSlackBotOperations } from "@repo/wire/workspace-slack-bot";
import { workspaceOperations } from "@repo/wire/workspaces";
import { declaredProcedure } from "./base.js";
import { HOSTED_ERRORS } from "./errors.js";

type HostedOperations = OperationTable<
  readonly [
    ...typeof automationOperations,
    ...typeof laterOperations,
    ...typeof taskOperations,
    ...typeof taskFileOperations,
    ...typeof taskFollowerOperations,
    ...typeof taskSectionOperations,
    ...typeof repositoryPinOperations,
    ...typeof workspaceOperations,
    ...typeof workspaceInvitationOperations,
    ...typeof workspaceEnvironmentOperations,
    ...typeof workspaceSandboxSetupOperations,
    ...typeof workspaceSandboxSizeOperations,
    ...typeof managerMemberOperations,
    ...typeof slackConfigTokenOperations,
    ...typeof slackManagerAppOperations,
    ...typeof slackMemberTokenOperations,
    ...typeof workspaceSlackBotOperations,
    ...typeof accountOperations,
    ...typeof billingOperations,
    ...typeof modelOperations,
    ...typeof supportAccessOperations,
    ...typeof pushDeviceOperations,
    ...typeof liveActivityOperations,
    ...typeof eventOperations,
    ...typeof githubOperations,
    ...typeof githubTokenOperations,
    ...typeof workspaceGithubOperations,
    ...typeof pullRequestOperations,
    ...typeof pullRequestChapterOperations,
    ...typeof agentOperations,
    ...typeof agentPullRequestOperations,
    ...typeof agentBrowserTabOperations,
    ...typeof agentEnvironmentOperations,
    ...typeof agentFollowerOperations,
    ...typeof agentPageOperations,
    ...typeof agentPortOperations,
    ...typeof agentViewerOperations,
    ...typeof integrationOperations,
    ...typeof customMcpServerOperations,
    ...typeof mcpClientOperations,
    ...typeof installedSkillOperations,
    ...typeof workspaceLinearOperations,
    ...typeof workspaceSentryOperations,
    ...typeof linkPreviewOperations,
    ...typeof messageOperations,
    ...typeof inboxOperations,
    ...typeof descriptionCommentOperations,
    ...typeof mediaCommentOperations,
    ...typeof pageCommentOperations,
    ...typeof deviceAgentOperations,
    ...typeof hostOperations,
    ...typeof machineCommandOperations,
    ...typeof sentOperations,
    ...typeof dictationOperations,
    ...typeof voiceOperations,
    ...typeof adminOperations,
  ]
>;

export const hostedOperations: HostedOperations = defineOperations([
  ...automationOperations,
  ...laterOperations,
  ...taskOperations,
  ...taskFileOperations,
  ...taskFollowerOperations,
  ...taskSectionOperations,
  ...repositoryPinOperations,
  ...workspaceOperations,
  ...workspaceInvitationOperations,
  ...workspaceEnvironmentOperations,
  ...workspaceSandboxSetupOperations,
  ...workspaceSandboxSizeOperations,
  ...managerMemberOperations,
  ...slackConfigTokenOperations,
  ...slackManagerAppOperations,
  ...slackMemberTokenOperations,
  ...workspaceSlackBotOperations,
  ...accountOperations,
  ...billingOperations,
  ...modelOperations,
  ...supportAccessOperations,
  ...pushDeviceOperations,
  ...liveActivityOperations,
  ...eventOperations,
  ...githubOperations,
  ...githubTokenOperations,
  ...workspaceGithubOperations,
  ...pullRequestOperations,
  ...pullRequestChapterOperations,
  ...agentOperations,
  ...agentPullRequestOperations,
  ...agentBrowserTabOperations,
  ...agentEnvironmentOperations,
  ...agentFollowerOperations,
  ...agentPageOperations,
  ...agentPortOperations,
  ...agentViewerOperations,
  ...integrationOperations,
  ...customMcpServerOperations,
  ...mcpClientOperations,
  ...installedSkillOperations,
  ...workspaceLinearOperations,
  ...workspaceSentryOperations,
  ...linkPreviewOperations,
  ...messageOperations,
  ...inboxOperations,
  ...descriptionCommentOperations,
  ...mediaCommentOperations,
  ...pageCommentOperations,
  ...deviceAgentOperations,
  ...hostOperations,
  ...machineCommandOperations,
  ...sentOperations,
  ...dictationOperations,
  ...voiceOperations,
  ...adminOperations,
]);

type DeclaredRefusals = (typeof declaredProcedure)["~orpc"]["errorMap"];

export const operationsContract: OperationContract<
  typeof hostedOperations,
  DeclaredRefusals,
  typeof HOSTED_ERRORS
> = toContract(hostedOperations, declaredProcedure, HOSTED_ERRORS);
