import { type AccountProcedureSeams, accountProcedures } from "../accounts/account-procedures.js";
import { type ModelsProcedureSeams, modelsProcedures } from "../accounts/models-procedures.js";
import {
  type SupportAccessProcedureSeams,
  supportAccessProcedures,
} from "../accounts/support-access-procedures.js";
import {
  type WorkspaceGithubProcedureSeams,
  workspaceGithubProcedures,
} from "../accounts/workspace-github-procedures.js";
import {
  type WorkspaceInvitationsProcedureSeams,
  workspaceInvitationsProcedures,
} from "../accounts/workspace-invitations-procedures.js";
import {
  type WorkspacesProcedureSeams,
  workspacesProcedures,
} from "../accounts/workspaces-procedures.js";
import { type AdminProcedureSeams, adminProcedures } from "../admin/admin-procedures.js";
import {
  type AgentBrowserTabsProcedureSeams,
  agentBrowserTabsProcedures,
} from "../agents/agent-browser-tabs-procedures.js";
import { agentEnvironmentProcedures } from "../agents/agent-environment-procedures.js";
import {
  type AgentFollowersProcedureSeams,
  agentFollowersProcedures,
} from "../agents/agent-followers-procedures.js";
import {
  type AgentPagesProcedureSeams,
  agentPagesProcedures,
} from "../agents/agent-pages-procedures.js";
import {
  type AgentPortsProcedureSeams,
  agentPortsProcedures,
} from "../agents/agent-ports-procedures.js";
import {
  type AgentPullRequestProcedureSeams,
  agentPullRequestProcedures,
} from "../agents/agent-pull-request-procedures.js";
import {
  type AgentViewersProcedureSeams,
  agentViewersProcedures,
} from "../agents/agent-viewers-procedures.js";
import { type AgentsProcedureSeams, agentsProcedures } from "../agents/agents-procedures.js";
import { instancePublishedCache } from "../agents/coder-host/published.js";
import {
  type DeviceAgentsProcedureSeams,
  deviceAgentsProcedures,
} from "../agents/device-agents-procedures.js";
import { type HostsProcedureSeams, hostsProcedures } from "../agents/hosts-procedures.js";
import {
  type MachineCommandsProcedureSeams,
  machineCommandsProcedures,
} from "../agents/machine-commands-procedures.js";
import { managerMembersProcedures } from "../agents/manager-members-procedures.js";
import { type MessagesProcedureSeams, messagesProcedures } from "../agents/messages-procedures.js";
import {
  type AutomationsProcedureSeams,
  automationsProcedures,
} from "../automations/automations-procedures.js";
import { billingProcedures } from "../billing/billing-procedures.js";
import {
  type PullRequestChaptersProcedureSeams,
  pullRequestChaptersProcedures,
} from "../chapters/pull-request-chapters-procedures.js";
import {
  type ComposerDraftsProcedureSeams,
  composerDraftsProcedures,
} from "../composer-drafts/composer-drafts-procedures.js";
import {
  type CustomMcpProcedureSeams,
  customMcpProcedures,
} from "../custom-mcp/custom-mcp-procedures.js";
import {
  type DictationProcedureSeams,
  dictationProcedures,
} from "../dictation/dictation-procedures.js";
import { type EventsProcedureSeams, eventsProcedures } from "../events/events-procedures.js";
import { type GitHubProcedureSeams, githubProcedures } from "../github/github-procedures.js";
import {
  type GitHubTokenProcedureSeams,
  githubTokenProcedures,
} from "../github/github-token-procedures.js";
import {
  type RepositoryPinsProcedureSeams,
  repositoryPinsProcedures,
} from "../github/repository-pins-procedures.js";
import {
  type RepositoryPullRequestProcedureSeams,
  repositoryPullRequestProcedures,
} from "../github/repository-pull-request-procedures.js";
import { type InboxProcedureSeams, inboxProcedures } from "../inbox/inbox-procedures.js";
import {
  type InstalledSkillsProcedureSeams,
  installedSkillsProcedures,
} from "../installed-skills/installed-skills-procedures.js";
import {
  type IntegrationsProcedureSeams,
  integrationsProcedures,
} from "../integrations/integrations-procedures.js";
import { type LaterProcedureSeams, laterProcedures } from "../later/later-procedures.js";
import {
  type LinkPreviewsProcedureSeams,
  linkPreviewsProcedures,
} from "../link-previews/link-preview-procedures.js";
import { type LiveProcedureSeams, liveProcedures } from "../live/live-procedures.js";
import {
  type McpClientsProcedureSeams,
  mcpClientsProcedures,
} from "../member-mcp/clients-procedures.js";
import {
  type LiveActivitiesProcedureSeams,
  liveActivitiesProcedures,
} from "../push/live-activities-procedures.js";
import {
  type PushDevicesProcedureSeams,
  pushDevicesProcedures,
} from "../push/push-devices-procedures.js";
import { type SentProcedureSeams, sentProcedures } from "../sent/sent-procedures.js";
import { type SlackBotProcedureSeams, slackBotProcedures } from "../slack/slack-bot-procedures.js";
import {
  type SlackConfigTokenProcedureSeams,
  slackConfigTokenProcedures,
} from "../slack/slack-config-token-procedures.js";
import {
  type SlackManagerAppProcedureSeams,
  slackManagerAppProcedures,
} from "../slack/slack-manager-app-procedures.js";
import {
  type SlackMemberTokenProcedureSeams,
  slackMemberTokenProcedures,
} from "../slack/slack-member-token-procedures.js";
import {
  type DescriptionCommentsProcedureSeams,
  descriptionCommentsProcedures,
} from "../tasks/description-comments-procedures.js";
import {
  type MediaCommentsProcedureSeams,
  mediaCommentsProcedures,
} from "../tasks/media-comments-procedures.js";
import {
  type PageCommentsProcedureSeams,
  pageCommentsProcedures,
} from "../tasks/page-comments-procedures.js";
import {
  type TaskFilesProcedureSeams,
  taskFilesProcedures,
} from "../tasks/task-files-procedures.js";
import {
  type TaskFollowersProcedureSeams,
  taskFollowersProcedures,
} from "../tasks/task-followers-procedures.js";
import {
  type TaskSectionsProcedureSeams,
  taskSectionsProcedures,
} from "../tasks/task-sections-procedures.js";
import { type TasksProcedureSeams, tasksProcedures } from "../tasks/tasks-procedures.js";
import {
  type LinearInstallProcedureSeams,
  linearInstallProcedures,
} from "../triggers/linear/linear-install-procedures.js";
import {
  type SentryInstallProcedureSeams,
  sentryInstallProcedures,
} from "../triggers/sentry/sentry-install-procedures.js";
import { type VoiceProcedureSeams, voiceProcedures } from "../voice/voice-procedures.js";
import {
  type WorkspaceEnvironmentProcedureSeams,
  workspaceEnvironmentProcedures,
} from "../workspace-environment/workspace-environment-procedures.js";
import {
  type WorkspaceSandboxSetupProcedureSeams,
  workspaceSandboxSetupProcedures,
} from "../workspace-sandbox-setup/workspace-sandbox-setup-procedures.js";
import {
  type WorkspaceSandboxSizeProcedureSeams,
  workspaceSandboxSizeProcedures,
} from "../workspace-sandbox-size/workspace-sandbox-size-procedures.js";
import { hostedRoot } from "./base.js";
import type { HostedRouter } from "./handler.js";

export type HostedRouterSeams = AccountProcedureSeams &
  AdminProcedureSeams &
  AgentBrowserTabsProcedureSeams &
  AgentPagesProcedureSeams &
  AgentPortsProcedureSeams &
  AgentPullRequestProcedureSeams &
  AgentsProcedureSeams &
  AutomationsProcedureSeams &
  DictationProcedureSeams &
  VoiceProcedureSeams &
  EventsProcedureSeams &
  GitHubProcedureSeams &
  GitHubTokenProcedureSeams &
  HostsProcedureSeams &
  InboxProcedureSeams &
  InstalledSkillsProcedureSeams &
  IntegrationsProcedureSeams &
  LinkPreviewsProcedureSeams &
  LiveProcedureSeams &
  DeviceAgentsProcedureSeams &
  MachineCommandsProcedureSeams &
  McpClientsProcedureSeams &
  MessagesProcedureSeams &
  ModelsProcedureSeams &
  DescriptionCommentsProcedureSeams &
  MediaCommentsProcedureSeams &
  PageCommentsProcedureSeams &
  PullRequestChaptersProcedureSeams &
  PushDevicesProcedureSeams &
  LiveActivitiesProcedureSeams &
  RepositoryPinsProcedureSeams &
  RepositoryPullRequestProcedureSeams &
  SupportAccessProcedureSeams &
  TaskFilesProcedureSeams &
  TaskFollowersProcedureSeams &
  AgentFollowersProcedureSeams &
  AgentViewersProcedureSeams &
  TaskSectionsProcedureSeams &
  ComposerDraftsProcedureSeams &
  LaterProcedureSeams &
  SentProcedureSeams &
  TasksProcedureSeams &
  WorkspaceEnvironmentProcedureSeams &
  CustomMcpProcedureSeams &
  WorkspaceSandboxSetupProcedureSeams &
  WorkspaceSandboxSizeProcedureSeams &
  WorkspaceGithubProcedureSeams &
  WorkspaceInvitationsProcedureSeams &
  LinearInstallProcedureSeams &
  SentryInstallProcedureSeams &
  SlackBotProcedureSeams &
  SlackConfigTokenProcedureSeams &
  SlackManagerAppProcedureSeams &
  SlackMemberTokenProcedureSeams &
  WorkspacesProcedureSeams;

export function hostedRouter(seams: HostedRouterSeams): HostedRouter {
  const published = { ...seams, published: instancePublishedCache() };

  return hostedRoot.router({
    account: accountProcedures(seams),
    admin: adminProcedures(seams),
    agentBrowserTabs: agentBrowserTabsProcedures(seams),
    agentEnvironment: agentEnvironmentProcedures(seams),
    agentFollowers: agentFollowersProcedures(seams),
    managerMembers: managerMembersProcedures(seams),
    agentPages: agentPagesProcedures(seams),
    agentPorts: agentPortsProcedures(seams),
    agentPullRequests: agentPullRequestProcedures(published),
    agentViewers: agentViewersProcedures(seams),
    agents: agentsProcedures(published),
    automations: automationsProcedures(seams),
    billing: billingProcedures(seams),
    customMcpServers: customMcpProcedures(seams),
    dictation: dictationProcedures(seams),
    events: eventsProcedures(seams),
    github: githubProcedures(seams),
    githubToken: githubTokenProcedures(seams),
    hosts: hostsProcedures(seams),
    inbox: inboxProcedures(seams),
    installedSkills: installedSkillsProcedures(seams),
    integrations: integrationsProcedures(seams),
    linkPreviews: linkPreviewsProcedures(seams),
    live: liveProcedures(seams),
    liveActivities: liveActivitiesProcedures(seams),
    deviceAgents: deviceAgentsProcedures(seams),
    machineCommands: machineCommandsProcedures(seams),
    mcpClients: mcpClientsProcedures(seams),
    messages: messagesProcedures(seams),
    models: modelsProcedures(seams),
    descriptionComments: descriptionCommentsProcedures(seams),
    mediaComments: mediaCommentsProcedures(seams),
    pageComments: pageCommentsProcedures(seams),
    tasks: tasksProcedures(seams),
    pullRequestChapters: pullRequestChaptersProcedures(published),
    pullRequests: repositoryPullRequestProcedures(seams),
    pushDevices: pushDevicesProcedures(seams),
    repositoryPins: repositoryPinsProcedures(seams),
    slackConfigToken: slackConfigTokenProcedures(seams),
    slackManagerApp: slackManagerAppProcedures(seams),
    slackMemberToken: slackMemberTokenProcedures(seams),
    supportAccess: supportAccessProcedures(seams),
    taskFiles: taskFilesProcedures(seams),
    taskFollowers: taskFollowersProcedures(seams),
    taskSections: taskSectionsProcedures(seams),
    composerDrafts: composerDraftsProcedures(seams),
    later: laterProcedures(seams),
    sent: sentProcedures(seams),
    voice: voiceProcedures(seams),
    workspaceEnvironment: workspaceEnvironmentProcedures(seams),
    workspaceSandboxSetup: workspaceSandboxSetupProcedures(seams),
    workspaceSandboxSize: workspaceSandboxSizeProcedures(seams),
    workspaceGithub: workspaceGithubProcedures(seams),
    workspaceInvitations: workspaceInvitationsProcedures(seams),
    workspaceLinear: linearInstallProcedures(seams),
    workspaceSentry: sentryInstallProcedures(seams),
    workspaceSlackBot: slackBotProcedures(seams),
    workspaces: workspacesProcedures(seams),
  });
}
