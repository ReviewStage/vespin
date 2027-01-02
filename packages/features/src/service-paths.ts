import { ACCOUNT_PATH } from "@repo/wire/account";
import { AGENTS_PATH, MANAGERS_PATH } from "@repo/wire/agents";
import { AUTOMATION_WORKSPACE_RUNS_PATH, AUTOMATIONS_PATH } from "@repo/wire/automations";
import { DEVICE_AGENT_PATH } from "@repo/wire/device-agents";
import { EVENTS_PATH } from "@repo/wire/events";
import { GITHUB_PATH } from "@repo/wire/github";
import { HOST_PATH } from "@repo/wire/hosts";
import { INBOX_PATH } from "@repo/wire/inbox";
import { INSTALLED_SKILLS_PATH } from "@repo/wire/installed-skills";
import { INTEGRATIONS_PATH } from "@repo/wire/integrations";
import { LATER_PATH } from "@repo/wire/later";
import { MACHINE_COMMAND_PATH } from "@repo/wire/machine-commands";
import { MCP_CLIENTS_PATH } from "@repo/wire/mcp-clients";
import { MEDIA_COMMENT_COUNTS_PATH } from "@repo/wire/media-comments";
import { PAGE_COMMENT_COUNTS_PATH } from "@repo/wire/page-comments";
import { SLACK_MEMBER_TOKEN_PATH } from "@repo/wire/slack-member-token";
import { SUPPORT_ACCESS_PATH } from "@repo/wire/support-access";
import { TASK_SECTIONS_PATH } from "@repo/wire/task-sections";
import { TASKS_PATH, WORKSPACES_PATH } from "@repo/wire/tasks";
import { WORKSPACE_GITHUB_PATH } from "@repo/wire/workspace-github";
import { WORKSPACE_INVITATION_PATH } from "@repo/wire/workspace-invitations";
import { WORKSPACE_LINEAR_PATH } from "@repo/wire/workspace-linear";
import { WORKSPACE_SENTRY_PATH } from "@repo/wire/workspace-sentry";
import { WORKSPACE_SLACK_BOT_PATH } from "@repo/wire/workspace-slack-bot";
import { WORKSPACE_PATH } from "@repo/wire/workspaces";

export const HOSTED_SERVICE_PATH = {
  EVENTS: EVENTS_PATH,
  FEEDBACK: "/api/feedback",
  ACCOUNT_PREFERENCES: ACCOUNT_PATH.PREFERENCES,
  ACCOUNT_ACCESS: ACCOUNT_PATH.ACCESS,
  ACCOUNT_VIEW_CHOICES: ACCOUNT_PATH.VIEW_CHOICES,
  ACCOUNT_MCP_CLIENTS: MCP_CLIENTS_PATH,
  ACCOUNT_SUPPORT_ACCESS: SUPPORT_ACCESS_PATH,
  ACCOUNT_INTEGRATIONS: INTEGRATIONS_PATH.ALL,
  ACCOUNT_INTEGRATIONS_SETTLE: INTEGRATIONS_PATH.SETTLE,
  ACCOUNT_INTEGRATIONS_BEGIN: "/api/account/integrations/begin",
  ACCOUNT_INTEGRATIONS_CONNECTED: "/api/account/integrations/connected",
  ACCOUNT_CUSTOM_MCP_SERVERS_BEGIN: "/api/account/custom-mcp-servers/begin",
  ACCOUNT_CUSTOM_MCP_SERVERS_CONNECTED: "/api/account/custom-mcp-servers/connected",
  ACCOUNT_CUSTOM_MCP_SERVERS_CLIENT_METADATA: "/api/account/custom-mcp-servers/client-metadata",
  INBOX: INBOX_PATH,
  LATER: LATER_PATH,
  INBOX_READ: "/api/inbox/read",
  INBOX_RANK: "/api/inbox/rank",
  LIVE_INBOX: "/api/live/inbox",
  LIVE_INBOX_ITEMS: "/api/live/inbox-items",
  LIVE_INBOX_OLDER: "/api/live/inbox-older",
  LIVE_INBOX_THREAD: "/api/live/inbox-thread",
  LIVE_TASK_RECORD: "/api/live/task-record",
  LIVE_TASK_PAGES: "/api/live/task-pages",
  LIVE_AGENT_PAGES: "/api/live/agent-pages",
  LIVE_AGENT_ORIGIN: "/api/live/agent-origin",
  LIVE_AGENT_SUGGESTION: "/api/live/agent-suggestion",
  LIVE_TASK_HISTORY: "/api/live/task-history",
  LIVE_TASK_COMMENTS: "/api/live/task-comments",
  LIVE_MEDIA_COMMENTS: "/api/live/media-comments",
  LIVE_PAGE_COMMENTS: "/api/live/page-comments",
  LIVE_TASK_BROWSER_TABS: "/api/live/task-browser-tabs",
  LIVE_AGENT_BROWSER_TABS: "/api/live/agent-browser-tabs",
  LIVE_AGENT_FOLLOWERS: "/api/live/agent-followers",
  LIVE_MANAGER_CHAT: "/api/live/manager-chat",
  LIVE_MANAGER_CHAT_THREAD: "/api/live/manager-chat-thread",
  LIVE_MANAGER_CHAT_PINS: "/api/live/manager-chat-pins",
  LIVE_MANAGER_THREADS: "/api/live/manager-threads",
  LIVE_MESSAGES: "/api/live/messages",
  LIVE_MESSAGE_QUOTES: "/api/live/message-quotes",
  LIVE_MANAGER_THREAD_ROWS: "/api/live/manager-thread-rows",
  LIVE_MANAGER_CHAT_PIN_ROWS: "/api/live/manager-chat-pin-rows",
  LIVE_AGENT_TRANSCRIPT: "/api/live/agent-transcript",
  LIVE_TASK_INBOX: "/api/live/task-inbox",
  LIVE_TASKS: "/api/live/tasks",
  LIVE_TASK_ROWS: "/api/live/task-rows",
  LIVE_TASK_RELATIONS: "/api/live/task-relations",
  LIVE_TASK_SEARCH: "/api/live/task-search",
  LIVE_INBOX_SEARCH: "/api/live/inbox-search",
  LIVE_MESSAGE_SEARCH: "/api/live/message-search",
  LIVE_TASK_PAGE: "/api/live/task-page",
  LIVE_PERSON_PAGE: "/api/live/person-page",
  LIVE_AUTOMATIONS: "/api/live/automations",
  LIVE_AUTOMATION_RUNS: "/api/live/automation-runs",
  LIVE_AUTOMATION_WORKSPACE_RUNS: "/api/live/automation-workspace-runs",
  LIVE_WORKSPACES: "/api/live/workspaces",
  LIVE_SIDEBAR: "/api/live/sidebar",
  LIVE_WORKSPACE_MEMBERS: "/api/live/workspace-members",
  LIVE_WORKSPACE_INVITATIONS: "/api/live/workspace-invitations",
  LIVE_WORKSPACE_MEMORIES: "/api/live/workspace-memories",
  LIVE_WORKSPACE_INTEGRATIONS: "/api/live/workspace-integrations",
  LIVE_WORKSPACE_SANDBOX_MOVED: "/api/live/workspace-sandbox-moved",
  LIVE_WORKSPACE_ENVIRONMENT: "/api/live/workspace-environment",
  LIVE_HOSTS: "/api/live/hosts",
  LIVE_MACHINES: "/api/live/machines",
  LIVE_MACHINE_ASKS: "/api/live/machine-asks",
  LIVE_PULL_REQUEST_CHAPTERS: "/api/live/pull-request-chapters",
  LIVE_REPOSITORY_PULL_REQUEST_CHAPTERS: "/api/live/repository-pull-request-chapters",
  LIVE_REPOSITORY_PULL_REQUEST_MOVED: "/api/live/repository-pull-request-moved",
  LIVE_INSTALLED_SKILLS: "/api/live/installed-skills",
  LIVE_INTEGRATION_STATUSES: "/api/live/integration-statuses",
  LIVE_ACCOUNT_PREFERENCES: "/api/live/account-preferences",
  LIVE_VIEW_CHOICES: "/api/live/view-choices",
  LIVE_LATER: "/api/live/later",
  AGENTS: AGENTS_PATH,
  MANAGERS: MANAGERS_PATH,
  RUNNER_TOKEN: "/api/agents/runner-token",
  GIT_CREDENTIAL: "/api/agents/git-credential",
  DEVICE_AGENT_DEVICES: DEVICE_AGENT_PATH.DEVICES,
  DEVICE_AGENT_PRESENCE: DEVICE_AGENT_PATH.PRESENCE,
  DEVICE_AGENT_LINES: DEVICE_AGENT_PATH.LINES,
  DEVICE_AGENT_LINE_CLAIM: DEVICE_AGENT_PATH.LINE_CLAIM,
  DEVICE_AGENT_LINE_STEP: DEVICE_AGENT_PATH.LINE_STEP,
  DEVICE_AGENT_REQUESTS: DEVICE_AGENT_PATH.REQUESTS,
  DEVICE_AGENT_REQUEST_CLAIM: DEVICE_AGENT_PATH.REQUEST_CLAIM,
  DEVICE_AGENT_SANDBOX_REQUESTS: DEVICE_AGENT_PATH.SANDBOX_REQUESTS,
  DEVICE_AGENT_SANDBOX_REQUEST_CLAIM: DEVICE_AGENT_PATH.SANDBOX_REQUEST_CLAIM,
  DEVICE_AGENT_SANDBOX_REPORT: DEVICE_AGENT_PATH.SANDBOX_REPORT,
  DEVICE_AGENT_ENROLL_OWN: DEVICE_AGENT_PATH.ENROLL_OWN,
  DEVICE_AGENT_LEAVE: DEVICE_AGENT_PATH.LEAVE,
  HOST_PAIRING_START: DEVICE_AGENT_PATH.PAIRING_START,
  HOST_PAIRING_POLL: DEVICE_AGENT_PATH.PAIRING_POLL,
  HOSTS: HOST_PATH.ALL,
  DEVICE_PRESENCE: HOST_PATH.PRESENCE,
  HOST_ALLOWED_APPS: HOST_PATH.ALLOWED_APPS,
  HOST_APP_ICON: HOST_PATH.APP_ICON,
  HOST_REMOVE: HOST_PATH.REMOVE,
  MACHINE_CHANGE: HOST_PATH.MACHINE_CHANGE,
  MACHINE_REMOVE: HOST_PATH.MACHINE_REMOVE,
  MACHINE_ASK_ANSWER: HOST_PATH.MACHINE_ASK_ANSWER,
  HOST_PAIRING: HOST_PATH.PAIRING,
  HOST_PAIRING_APPROVE: HOST_PATH.PAIRING_APPROVE,
  HOST_PAIRING_DENY: HOST_PATH.PAIRING_DENY,
  MACHINE_COMMANDS: MACHINE_COMMAND_PATH.ALL,
  MACHINE_COMMAND_CLAIM: MACHINE_COMMAND_PATH.CLAIM,
  MACHINE_COMMANDS_LISTENING: MACHINE_COMMAND_PATH.LISTENING,
  MACHINE_COMMAND_DEVICE: MACHINE_COMMAND_PATH.DEVICE,
  MACHINE_COMMAND_DEVICE_SETTINGS: MACHINE_COMMAND_PATH.DEVICE_SETTINGS,
  MACHINE_COMMAND_DEVICE_APP_LOOKS: MACHINE_COMMAND_PATH.DEVICE_APP_LOOKS,
  MACHINE_COMMAND_RECORDING: MACHINE_COMMAND_PATH.RECORDING,
  MACHINE_ASK: MACHINE_COMMAND_PATH.ASK,
  MACHINE_ASK_CLOSE: MACHINE_COMMAND_PATH.ASK_CLOSE,
  MACHINE_ASK_LAPSE: MACHINE_COMMAND_PATH.ASK_LAPSE,
  LIVE_MACHINE_COMMANDS: "/api/live/mac-commands",
  AUTOMATIONS: AUTOMATIONS_PATH,
  AUTOMATION_WORKSPACE_RUNS: AUTOMATION_WORKSPACE_RUNS_PATH,
  INSTALLED_SKILLS: INSTALLED_SKILLS_PATH,
  TASKS: TASKS_PATH,
  MEDIA_COMMENT_COUNTS: MEDIA_COMMENT_COUNTS_PATH,
  PAGE_COMMENT_COUNTS: PAGE_COMMENT_COUNTS_PATH,
  TASK_SECTIONS: TASK_SECTIONS_PATH,
  GITHUB_REPOSITORIES: GITHUB_PATH.REPOSITORIES,
  GITHUB_REPOSITORY_TREE: GITHUB_PATH.REPOSITORY_TREE,
  GITHUB_REPOSITORY_FILE: GITHUB_PATH.REPOSITORY_FILE,
  GITHUB_REPOSITORY_SKILLS: GITHUB_PATH.REPOSITORY_SKILLS,
  GITHUB_REPOSITORY_PULL_REQUEST: GITHUB_PATH.REPOSITORY_PULL_REQUEST,
  GITHUB_REPOSITORY_ISSUE: GITHUB_PATH.REPOSITORY_ISSUE,
  GITHUB_INSTALL: "/api/github/install",
  GITHUB_INSTALLED: "/api/github/installed",
  GITHUB_INSTALLED_AUTHORIZED: "/api/github/installed/authorized",
  GITHUB_TOKEN_REPOSITORIES: GITHUB_PATH.TOKEN_REPOSITORIES,
  GITHUB_TOKEN_REPOSITORIES_SET: GITHUB_PATH.TOKEN_REPOSITORIES_SET,
  GITHUB_APP_REPOSITORIES: GITHUB_PATH.APP_REPOSITORIES,
  GITHUB_APP_REPOSITORIES_SET: GITHUB_PATH.APP_REPOSITORIES_SET,
  WORKSPACES: WORKSPACES_PATH,
  WORKSPACE_GITHUB_CONNECT: WORKSPACE_GITHUB_PATH.CONNECT,
  WORKSPACE_GITHUB_DISCONNECT: WORKSPACE_GITHUB_PATH.DISCONNECT,
  WORKSPACE_GITHUB_MOVE: WORKSPACE_GITHUB_PATH.MOVE,
  WORKSPACE_SENTRY_INSTALL: WORKSPACE_SENTRY_PATH.INSTALL,
  WORKSPACE_SENTRY_INSTALLATIONS: WORKSPACE_SENTRY_PATH.INSTALLATIONS,
  WORKSPACE_SENTRY_DISCONNECT: WORKSPACE_SENTRY_PATH.DISCONNECT,
  WORKSPACE_LINEAR_INSTALL: WORKSPACE_LINEAR_PATH.INSTALL,
  WORKSPACE_LINEAR_INSTALLATIONS: WORKSPACE_LINEAR_PATH.INSTALLATIONS,
  WORKSPACE_LINEAR_DISCONNECT: WORKSPACE_LINEAR_PATH.DISCONNECT,
  WORKSPACE_SLACK_BOT_INSTALL: WORKSPACE_SLACK_BOT_PATH.INSTALL,
  SLACK_OAUTH_CALLBACK: "/api/slack/oauth/callback",
  SLACK_MEMBER_TOKEN_CONNECT: SLACK_MEMBER_TOKEN_PATH.CONNECT,
  SLACK_MEMBER_TOKEN_DISCONNECT: SLACK_MEMBER_TOKEN_PATH.DISCONNECT,
  SENTRY_INSTALLED: "/api/triggers/sentry/installed",
  LINEAR_INSTALLED: "/api/triggers/linear/installed",
  WORKSPACES_RENAME: WORKSPACE_PATH.RENAME,
  WORKSPACES_SLUG_SET: WORKSPACE_PATH.SLUG_SET,
  WORKSPACES_PHOTO_SET: WORKSPACE_PATH.PHOTO_SET,
  WORKSPACES_EXPERIMENT_SET: WORKSPACE_PATH.EXPERIMENT_SET,
  WORKSPACES_MEMBERS: WORKSPACE_PATH.MEMBERS,
  WORKSPACES_MEMBERS_REMOVE: WORKSPACE_PATH.MEMBERS_REMOVE,
  WORKSPACES_MEMBERS_ROLE: WORKSPACE_PATH.MEMBERS_ROLE,
  WORKSPACES_TRANSFER: WORKSPACE_PATH.TRANSFER,
  WORKSPACES_LEAVE: WORKSPACE_PATH.LEAVE,
  WORKSPACES_DELETE: WORKSPACE_PATH.DELETE,
  WORKSPACES_INVITATIONS: WORKSPACE_INVITATION_PATH.ALL,
  WORKSPACES_INVITATIONS_BATCH: WORKSPACE_INVITATION_PATH.BATCH,
  WORKSPACES_INVITATIONS_CANCEL: WORKSPACE_INVITATION_PATH.CANCEL,
  WORKSPACES_INVITATION_OFFER: WORKSPACE_INVITATION_PATH.OFFER,
} as const;

export function automationPath(automationId: string): string {
  return `${HOSTED_SERVICE_PATH.AUTOMATIONS}/${encodeURIComponent(automationId)}`;
}

export function installedSkillPath(skillId: string): string {
  return `${HOSTED_SERVICE_PATH.INSTALLED_SKILLS}/${encodeURIComponent(skillId)}`;
}

export function automationWebhookPath(automationId: string): string {
  return `${automationPath(automationId)}/webhook`;
}

function taskPath(taskId: string): string {
  return `${HOSTED_SERVICE_PATH.TASKS}/${encodeURIComponent(taskId)}`;
}

export interface RepositoryPlace {
  readonly workspaceId: string;
  readonly repository: string;
}

export interface SkillsPlace {
  readonly workspaceId: string;
  readonly repository?: string;
}

function descriptionAttachmentsPath(taskId: string): string {
  return `${taskPath(taskId)}/attachments`;
}

export function descriptionAttachmentPath(taskId: string, attachmentId: string): string {
  return `${descriptionAttachmentsPath(taskId)}/${encodeURIComponent(attachmentId)}`;
}

export function mediaCommentsPath(attachmentId: string): string {
  return `/api/media/${encodeURIComponent(attachmentId)}/comments`;
}

export function pageCommentsPath(pageId: string): string {
  return `/api/pages/${encodeURIComponent(pageId)}/comments`;
}

export function commentThreadPath(threadId: string): string {
  return `/api/comments/${encodeURIComponent(threadId)}`;
}

export function commentFilePath(fileId: string): string {
  return `/api/comments/files/${encodeURIComponent(fileId)}`;
}

function inboxItemPath(itemId: string): string {
  return `/api/inbox/${encodeURIComponent(itemId)}`;
}

export function workspacePhotoPath(workspaceId: string): string {
  return `${HOSTED_SERVICE_PATH.WORKSPACES}/${encodeURIComponent(workspaceId)}/photo`;
}

export function inboxAttachmentPath(itemId: string, attachmentId: string): string {
  return `${inboxItemPath(itemId)}/attachments/${encodeURIComponent(attachmentId)}`;
}

export function agentPicturePath(agentId: string, pictureId: string, callId?: string): string {
  const agent = `/api/agents/${encodeURIComponent(agentId)}`;
  const owner = callId === undefined ? agent : `${agent}/subagents/${encodeURIComponent(callId)}`;

  return `${owner}/pictures/${encodeURIComponent(pictureId)}`;
}

const agentBackgroundsPath = (agentId: string): string =>
  `/api/agents/${encodeURIComponent(agentId)}/background`;

export function managerPhotoUploadPath(agentId: string): string {
  return `${agentBackgroundsPath(agentId)}/upload`;
}

export function managerPhotoPath(agentId: string): string {
  return `${agentBackgroundsPath(agentId)}/photo`;
}

export function agentBackgroundPath(agentId: string, pictureId: string): string {
  return `${agentBackgroundsPath(agentId)}/${encodeURIComponent(pictureId)}`;
}

export function agentGitHubImagePath(agentId: string, src: string): string {
  return `/api/agents/${encodeURIComponent(agentId)}/github-image?${new URLSearchParams({ src })}`;
}

export function pullRequestGitHubImagePath(
  place: { readonly workspaceId: string; readonly repository: string },
  src: string,
): string {
  const query = new URLSearchParams({
    workspaceId: place.workspaceId,
    repository: place.repository,
    src,
  });

  return `/api/pull-requests/github-image?${query}`;
}
