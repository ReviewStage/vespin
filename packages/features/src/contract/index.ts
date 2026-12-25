import { TASK_FILE_QUERY_FLAG } from "@repo/wire/task-files";
import { TASK_START_STATUS } from "@repo/wire/tasks";
import { adminContract } from "./admin.js";
import { agentBrowserTabsContract } from "./agent-browser-tabs.js";
import { agentEnvironmentContract } from "./agent-environment.js";
import { agentFollowersContract } from "./agent-followers.js";
import { agentPagesContract } from "./agent-pages.js";
import { agentPortsContract } from "./agent-ports.js";
import { agentPullRequestsContract } from "./agent-pull-requests.js";
import { agentViewersContract } from "./agent-viewers.js";
import { agentsContract } from "./agents.js";
import { customMcpServersContract } from "./custom-mcp-servers.js";
import { descriptionCommentsContract } from "./description-comments.js";
import { deviceAgentsContract } from "./device-agents.js";
import { dictationContract } from "./dictation.js";
import { githubContract } from "./github.js";
import { githubTokenContract } from "./github-token.js";
import { hostsContract } from "./hosts.js";
import { inboxContract } from "./inbox.js";
import { installedSkillsContract } from "./installed-skills.js";
import { integrationsContract } from "./integrations.js";
import { linkPreviewsContract } from "./link-previews.js";
import { liveContract } from "./live.js";
import { machineCommandsContract } from "./machine-commands.js";
import { mcpClientsContract } from "./mcp-clients.js";
import { mediaCommentsContract } from "./media-comments.js";
import { messagesContract } from "./messages.js";
import { operationsContract } from "./operations.js";
import { pageCommentsContract } from "./page-comments.js";
import { pullRequestChaptersContract } from "./pull-request-chapters.js";
import { pullRequestsContract } from "./pull-requests.js";
import { sentContract } from "./sent.js";
import { voiceContract } from "./voice.js";
import { workspaceGithubContract } from "./workspace-github.js";
import { workspaceLinearContract } from "./workspace-linear.js";
import { workspaceSentryContract } from "./workspace-sentry.js";

export { AGENT_PORTS_FORWARDING, type AgentPortsForwarding } from "./agent-ports.js";

export { AGENT_START_STATUS } from "./agents.js";

export { bodyCap, declaredProcedure, getBodyCap, isNavigable, navigable } from "./base.js";

export { HOSTED_ERRORS } from "./errors.js";

export { GITHUB_REPOSITORY_TREE_RECURSIVE } from "./github.js";

export { integrationStatusesReadSchema } from "./integrations.js";

export { hostedOperations } from "./operations.js";

export { TASK_FILE_QUERY_FLAG, TASK_START_STATUS };

export type HostedContract = typeof operationsContract & {
  admin: typeof adminContract;
  agentBrowserTabs: typeof agentBrowserTabsContract;
  agentEnvironment: typeof agentEnvironmentContract;
  agentFollowers: typeof agentFollowersContract;
  agentPages: typeof agentPagesContract;
  agentPorts: typeof agentPortsContract;
  agentPullRequests: typeof agentPullRequestsContract;
  agentViewers: typeof agentViewersContract;
  agents: typeof agentsContract;
  customMcpServers: typeof customMcpServersContract;
  dictation: typeof dictationContract;
  github: typeof githubContract;
  githubToken: typeof githubTokenContract;
  hosts: typeof hostsContract;
  inbox: typeof inboxContract;
  installedSkills: typeof installedSkillsContract;
  integrations: typeof integrationsContract;
  linkPreviews: typeof linkPreviewsContract;
  live: typeof liveContract;
  deviceAgents: typeof deviceAgentsContract;
  machineCommands: typeof machineCommandsContract;
  mediaComments: typeof mediaCommentsContract;
  pageComments: typeof pageCommentsContract;
  mcpClients: typeof mcpClientsContract;
  messages: typeof messagesContract;
  descriptionComments: typeof descriptionCommentsContract;
  pullRequestChapters: typeof pullRequestChaptersContract;
  pullRequests: typeof pullRequestsContract;
  sent: typeof sentContract;
  voice: typeof voiceContract;
  workspaceGithub: typeof workspaceGithubContract;
  workspaceLinear: typeof workspaceLinearContract;
  workspaceSentry: typeof workspaceSentryContract;
};

export const hostedContract: HostedContract = {
  admin: adminContract,
  agentBrowserTabs: agentBrowserTabsContract,
  agentEnvironment: agentEnvironmentContract,
  agentFollowers: agentFollowersContract,
  agentPages: agentPagesContract,
  agentPorts: agentPortsContract,
  agentPullRequests: agentPullRequestsContract,
  agentViewers: agentViewersContract,
  agents: agentsContract,
  customMcpServers: customMcpServersContract,
  dictation: dictationContract,
  github: githubContract,
  githubToken: githubTokenContract,
  hosts: hostsContract,
  inbox: inboxContract,
  installedSkills: installedSkillsContract,
  integrations: integrationsContract,
  linkPreviews: linkPreviewsContract,
  live: liveContract,
  deviceAgents: deviceAgentsContract,
  machineCommands: machineCommandsContract,
  mediaComments: mediaCommentsContract,
  pageComments: pageCommentsContract,
  mcpClients: mcpClientsContract,
  messages: messagesContract,
  descriptionComments: descriptionCommentsContract,
  pullRequestChapters: pullRequestChaptersContract,
  pullRequests: pullRequestsContract,
  sent: sentContract,
  voice: voiceContract,
  workspaceGithub: workspaceGithubContract,
  workspaceLinear: workspaceLinearContract,
  workspaceSentry: workspaceSentryContract,
  ...operationsContract,
};
