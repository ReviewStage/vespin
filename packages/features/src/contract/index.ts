import { TASK_FILE_QUERY_FLAG } from "@repo/wire/task-files";
import { TASK_START_STATUS } from "@repo/wire/tasks";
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
import { billingContract } from "./billing.js";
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
import { linkPreviewsContract } from "./link-previews.js";
import { liveContract } from "./live.js";
import { liveActivitiesContract } from "./live-activities.js";
import { machineCommandsContract } from "./machine-commands.js";
import { mcpClientsContract } from "./mcp-clients.js";
import { mediaCommentsContract } from "./media-comments.js";
import { messagesContract } from "./messages.js";
import { modelsContract } from "./models.js";
import { operationsContract } from "./operations.js";
import { pageCommentsContract } from "./page-comments.js";
import { pullRequestChaptersContract } from "./pull-request-chapters.js";
import { pullRequestsContract } from "./pull-requests.js";
import { pushDevicesContract } from "./push-devices.js";
import { sentContract } from "./sent.js";
import { slackConfigTokenContract } from "./slack-config-token.js";
import { slackManagerAppContract } from "./slack-manager-app.js";
import { slackMemberTokenContract } from "./slack-member-token.js";
import { supportAccessContract } from "./support-access.js";
import { voiceContract } from "./voice.js";
import { workspaceGithubContract } from "./workspace-github.js";
import { workspaceLinearContract } from "./workspace-linear.js";
import { workspaceSentryContract } from "./workspace-sentry.js";
import { workspaceSlackBotContract } from "./workspace-slack-bot.js";

export { AGENT_PORTS_FORWARDING, type AgentPortsForwarding } from "./agent-ports.js";

export { AGENT_START_STATUS } from "./agents.js";

export { bodyCap, declaredProcedure, getBodyCap, isNavigable, navigable } from "./base.js";

export { HOSTED_ERRORS } from "./errors.js";

export { GITHUB_REPOSITORY_TREE_RECURSIVE } from "./github.js";

export { integrationStatusesReadSchema } from "./integrations.js";

export { hostedOperations } from "./operations.js";

export { TASK_FILE_QUERY_FLAG, TASK_START_STATUS };

export type HostedContract = typeof operationsContract & {
  account: typeof accountContract;
  admin: typeof adminContract;
  agentBrowserTabs: typeof agentBrowserTabsContract;
  agentEnvironment: typeof agentEnvironmentContract;
  agentFollowers: typeof agentFollowersContract;
  agentPages: typeof agentPagesContract;
  agentPorts: typeof agentPortsContract;
  agentPullRequests: typeof agentPullRequestsContract;
  agentViewers: typeof agentViewersContract;
  agents: typeof agentsContract;
  billing: typeof billingContract;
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
  pullRequestChapters: typeof pullRequestChaptersContract;
  pullRequests: typeof pullRequestsContract;
  pushDevices: typeof pushDevicesContract;
  slackConfigToken: typeof slackConfigTokenContract;
  slackManagerApp: typeof slackManagerAppContract;
  slackMemberToken: typeof slackMemberTokenContract;
  supportAccess: typeof supportAccessContract;
  sent: typeof sentContract;
  voice: typeof voiceContract;
  workspaceGithub: typeof workspaceGithubContract;
  workspaceLinear: typeof workspaceLinearContract;
  workspaceSentry: typeof workspaceSentryContract;
  workspaceSlackBot: typeof workspaceSlackBotContract;
};

export const hostedContract: HostedContract = {
  account: accountContract,
  admin: adminContract,
  agentBrowserTabs: agentBrowserTabsContract,
  agentEnvironment: agentEnvironmentContract,
  agentFollowers: agentFollowersContract,
  agentPages: agentPagesContract,
  agentPorts: agentPortsContract,
  agentPullRequests: agentPullRequestsContract,
  agentViewers: agentViewersContract,
  agents: agentsContract,
  billing: billingContract,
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
  pullRequestChapters: pullRequestChaptersContract,
  pullRequests: pullRequestsContract,
  pushDevices: pushDevicesContract,
  slackConfigToken: slackConfigTokenContract,
  slackManagerApp: slackManagerAppContract,
  slackMemberToken: slackMemberTokenContract,
  supportAccess: supportAccessContract,
  sent: sentContract,
  voice: voiceContract,
  workspaceGithub: workspaceGithubContract,
  workspaceLinear: workspaceLinearContract,
  workspaceSentry: workspaceSentryContract,
  workspaceSlackBot: workspaceSlackBotContract,
  ...operationsContract,
};
