import { type OperationContract, toContract } from "@repo/wire/operation";
import { accountContract } from "./account.js";
import { adminContract } from "./admin.js";
import { agentBrowserTabsContract } from "./agent-browser-tabs.js";
import { agentEnvironmentContract } from "./agent-environment.js";
import { agentFollowersContract } from "./agent-followers.js";
import { agentPagesContract } from "./agent-pages.js";
import { agentPortsContract } from "./agent-ports.js";
import { agentPullRequestsContract } from "./agent-pull-requests.js";
import { agentViewersContract } from "./agent-viewers.js";
import { agentsContract } from "./agents.js";
import { automationsContract } from "./automations.js";
import { declaredProcedure } from "./base.js";
import { billingContract } from "./billing.js";
import { composerDraftsContract } from "./composer-drafts.js";
import { customMcpServersContract } from "./custom-mcp-servers.js";
import { descriptionCommentsContract } from "./description-comments.js";
import { deviceAgentsContract } from "./device-agents.js";
import { dictationContract } from "./dictation.js";
import { eventsContract } from "./events.js";
import { githubContract } from "./github.js";
import { githubTokenContract } from "./github-token.js";
import { hostsContract } from "./hosts.js";
import { inboxContract } from "./inbox.js";
import { installedSkillsContract } from "./installed-skills.js";
import { integrationsContract } from "./integrations.js";
import { laterContract } from "./later.js";
import { linkPreviewsContract } from "./link-previews.js";
import { liveContract } from "./live.js";
import { liveActivitiesContract } from "./live-activities.js";
import { machineCommandsContract } from "./machine-commands.js";
import { managerMembersContract } from "./manager-members.js";
import { mcpClientsContract } from "./mcp-clients.js";
import { mediaCommentsContract } from "./media-comments.js";
import { messagesContract } from "./messages.js";
import { modelsContract } from "./models.js";
import { hostedOperations } from "./operations.js";
import { pageCommentsContract } from "./page-comments.js";
import { pullRequestChaptersContract } from "./pull-request-chapters.js";
import { pullRequestsContract } from "./pull-requests.js";
import { pushDevicesContract } from "./push-devices.js";
import { repositoryPinsContract } from "./repository-pins.js";
import { sentContract } from "./sent.js";
import { slackConfigTokenContract } from "./slack-config-token.js";
import { slackManagerAppContract } from "./slack-manager-app.js";
import { slackMemberTokenContract } from "./slack-member-token.js";
import { supportAccessContract } from "./support-access.js";
import { taskFilesContract } from "./task-files.js";
import { taskFollowersContract } from "./task-followers.js";
import { taskSectionsContract } from "./task-sections.js";
import { tasksContract } from "./tasks.js";
import { voiceContract } from "./voice.js";
import { workspaceEnvironmentContract } from "./workspace-environment.js";
import { workspaceGithubContract } from "./workspace-github.js";
import { workspaceInvitationsContract } from "./workspace-invitations.js";
import { workspaceLinearContract } from "./workspace-linear.js";
import { workspaceSandboxSetupContract } from "./workspace-sandbox-setup.js";
import { workspaceSandboxSizeContract } from "./workspace-sandbox-size.js";
import { workspaceSentryContract } from "./workspace-sentry.js";
import { workspaceSlackBotContract } from "./workspace-slack-bot.js";
import { workspacesContract } from "./workspaces.js";

export { AGENT_PORTS_FORWARDING, type AgentPortsForwarding } from "./agent-ports.js";

export { AGENT_START_STATUS } from "./agents.js";

export { bodyCap, declaredProcedure, getBodyCap, isNavigable, navigable } from "./base.js";

export { HOSTED_ERRORS } from "./errors.js";

export { GITHUB_REPOSITORY_TREE_RECURSIVE } from "./github.js";

export { integrationStatusesReadSchema } from "./integrations.js";

export { TASK_FILE_QUERY_FLAG } from "./task-files.js";

export { TASK_START_STATUS } from "./tasks.js";

type DeclaredRefusals = (typeof declaredProcedure)["~orpc"]["errorMap"];

export type HostedContract = OperationContract<typeof hostedOperations, DeclaredRefusals> & {
  account: typeof accountContract;
  admin: typeof adminContract;
  agentBrowserTabs: typeof agentBrowserTabsContract;
  agentEnvironment: typeof agentEnvironmentContract;
  agentFollowers: typeof agentFollowersContract;
  managerMembers: typeof managerMembersContract;
  agentPages: typeof agentPagesContract;
  agentPorts: typeof agentPortsContract;
  agentPullRequests: typeof agentPullRequestsContract;
  agentViewers: typeof agentViewersContract;
  agents: typeof agentsContract;
  automations: typeof automationsContract;
  billing: typeof billingContract;
  composerDrafts: typeof composerDraftsContract;
  customMcpServers: typeof customMcpServersContract;
  dictation: typeof dictationContract;
  events: typeof eventsContract;
  github: typeof githubContract;
  githubToken: typeof githubTokenContract;
  hosts: typeof hostsContract;
  inbox: typeof inboxContract;
  installedSkills: typeof installedSkillsContract;
  integrations: typeof integrationsContract;
  linkPreviews: typeof linkPreviewsContract;
  live: typeof liveContract;
  liveActivities: typeof liveActivitiesContract;
  deviceAgents: typeof deviceAgentsContract;
  machineCommands: typeof machineCommandsContract;
  mediaComments: typeof mediaCommentsContract;
  pageComments: typeof pageCommentsContract;
  mcpClients: typeof mcpClientsContract;
  messages: typeof messagesContract;
  models: typeof modelsContract;
  descriptionComments: typeof descriptionCommentsContract;
  tasks: typeof tasksContract;
  pullRequestChapters: typeof pullRequestChaptersContract;
  pullRequests: typeof pullRequestsContract;
  pushDevices: typeof pushDevicesContract;
  repositoryPins: typeof repositoryPinsContract;
  slackConfigToken: typeof slackConfigTokenContract;
  slackManagerApp: typeof slackManagerAppContract;
  slackMemberToken: typeof slackMemberTokenContract;
  supportAccess: typeof supportAccessContract;
  taskFiles: typeof taskFilesContract;
  taskFollowers: typeof taskFollowersContract;
  taskSections: typeof taskSectionsContract;
  later: typeof laterContract;
  sent: typeof sentContract;
  voice: typeof voiceContract;
  workspaceEnvironment: typeof workspaceEnvironmentContract;
  workspaceSandboxSetup: typeof workspaceSandboxSetupContract;
  workspaceSandboxSize: typeof workspaceSandboxSizeContract;
  workspaceGithub: typeof workspaceGithubContract;
  workspaceInvitations: typeof workspaceInvitationsContract;
  workspaceLinear: typeof workspaceLinearContract;
  workspaceSentry: typeof workspaceSentryContract;
  workspaceSlackBot: typeof workspaceSlackBotContract;
  workspaces: typeof workspacesContract;
};

export const hostedContract: HostedContract = {
  account: accountContract,
  admin: adminContract,
  agentBrowserTabs: agentBrowserTabsContract,
  agentEnvironment: agentEnvironmentContract,
  agentFollowers: agentFollowersContract,
  managerMembers: managerMembersContract,
  agentPages: agentPagesContract,
  agentPorts: agentPortsContract,
  agentPullRequests: agentPullRequestsContract,
  agentViewers: agentViewersContract,
  agents: agentsContract,
  automations: automationsContract,
  billing: billingContract,
  composerDrafts: composerDraftsContract,
  customMcpServers: customMcpServersContract,
  dictation: dictationContract,
  events: eventsContract,
  github: githubContract,
  githubToken: githubTokenContract,
  hosts: hostsContract,
  inbox: inboxContract,
  installedSkills: installedSkillsContract,
  integrations: integrationsContract,
  linkPreviews: linkPreviewsContract,
  live: liveContract,
  liveActivities: liveActivitiesContract,
  deviceAgents: deviceAgentsContract,
  machineCommands: machineCommandsContract,
  mediaComments: mediaCommentsContract,
  pageComments: pageCommentsContract,
  mcpClients: mcpClientsContract,
  messages: messagesContract,
  models: modelsContract,
  descriptionComments: descriptionCommentsContract,
  tasks: tasksContract,
  pullRequestChapters: pullRequestChaptersContract,
  pullRequests: pullRequestsContract,
  pushDevices: pushDevicesContract,
  repositoryPins: repositoryPinsContract,
  slackConfigToken: slackConfigTokenContract,
  slackManagerApp: slackManagerAppContract,
  slackMemberToken: slackMemberTokenContract,
  supportAccess: supportAccessContract,
  taskFiles: taskFilesContract,
  taskFollowers: taskFollowersContract,
  taskSections: taskSectionsContract,
  later: laterContract,
  sent: sentContract,
  voice: voiceContract,
  workspaceEnvironment: workspaceEnvironmentContract,
  workspaceSandboxSetup: workspaceSandboxSetupContract,
  workspaceSandboxSize: workspaceSandboxSizeContract,
  workspaceGithub: workspaceGithubContract,
  workspaceInvitations: workspaceInvitationsContract,
  workspaceLinear: workspaceLinearContract,
  workspaceSentry: workspaceSentryContract,
  workspaceSlackBot: workspaceSlackBotContract,
  workspaces: workspacesContract,
  ...toContract(hostedOperations, declaredProcedure),
};
