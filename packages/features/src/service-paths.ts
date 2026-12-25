import { AUTOMATION_WORKSPACE_RUNS_PATH, AUTOMATIONS_PATH } from "@repo/wire/automations";
import { LATER_PATH } from "@repo/wire/later";
import { REPOSITORY_PINS_PATH } from "@repo/wire/repository-pins";
import { TASK_SECTIONS_PATH } from "@repo/wire/task-sections";
import { TASKS_PATH, WORKSPACES_PATH } from "@repo/wire/tasks";

export const HOSTED_SERVICE_PATH = {
  EVENTS: "/api/events",
  FEEDBACK: "/api/feedback",
  ACCOUNT_FEEDBACK: "/api/account/feedback",
  ACCOUNT_PREFERENCES: "/api/account/preferences",
  ACCOUNT_ACCESS: "/api/account/access",
  ACCOUNT_ROLLOUTS: "/api/account/rollouts",
  ACCOUNT_PROVIDER_KEYS: "/api/account/provider-keys",
  ACCOUNT_SOUNDS: "/api/account/sounds",
  ACCOUNT_SOUND_CHOICE: "/api/account/sounds/choice",
  ACCOUNT_VIEW_CHOICES: "/api/account/view-choices",
  ACCOUNT_SUBSCRIPTION_LABEL: "/api/account/provider-keys/label",
  ACCOUNT_RESET_CREDIT: "/api/account/provider-keys/reset-credit",
  ACCOUNT_PLAN_USAGE: "/api/account/provider-keys/usage",
  ACCOUNT_SUBSCRIPTION_ORDER: "/api/account/provider-keys/order",
  ACCOUNT_SUBSCRIPTION_STOP_AT: "/api/account/provider-keys/stop-at",
  ACCOUNT_CHATGPT_DEVICE: "/api/account/chatgpt/device",
  ACCOUNT_CHATGPT_DEVICE_POLL: "/api/account/chatgpt/device/poll",
  ACCOUNT_CHATGPT_DEVICE_CANCEL: "/api/account/chatgpt/device/cancel",
  ACCOUNT_GEMINI_PLAN_LOGIN: "/api/account/gemini/plan-login",
  ACCOUNT_GEMINI_PLAN_LOGIN_POLL: "/api/account/gemini/plan-login/poll",
  ACCOUNT_GEMINI_PLAN_LOGIN_CODE: "/api/account/gemini/plan-login/code",
  ACCOUNT_GEMINI_PLAN_LOGIN_CANCEL: "/api/account/gemini/plan-login/cancel",
  ACCOUNT_MEMORIES: "/api/account/memories",
  ACCOUNT_ALLOWED_COMMANDS: "/api/account/allowed-commands",
  ACCOUNT_MEMORIES_SEARCH: "/api/account/memories/search",
  ACCOUNT_PUSH_DEVICES: "/api/account/push-devices",
  ACCOUNT_PUSH_DEVICES_UNREGISTER: "/api/account/push-devices/unregister",
  ACCOUNT_PUSH_DEVICES_STATUS: "/api/account/push-devices/status",
  ACCOUNT_PUSH_DEVICES_NOTIFY: "/api/account/push-devices/notify",
  ACCOUNT_LIVE_ACTIVITIES_START_TOKEN: "/api/account/live-activities/start-token",
  ACCOUNT_LIVE_ACTIVITIES_ACTIVITY_TOKEN: "/api/account/live-activities/activity-token",
  ACCOUNT_LIVE_ACTIVITIES_ENDED: "/api/account/live-activities/ended",
  ACCOUNT_PRESENCE: "/api/account/presence",
  ACCOUNT_TIME_ZONE: "/api/account/time-zone",
  ACCOUNT_MCP_CLIENTS: "/api/account/mcp-clients",
  DICTATION: "/api/dictation",
  VOICE_SESSION: "/api/voice/session",
  ACCOUNT_SUPPORT_ACCESS: "/api/account/support-access",
  ACCOUNT_INTEGRATIONS: "/api/account/integrations",
  ACCOUNT_INTEGRATIONS_SETTLE: "/api/account/integrations/settle",
  ACCOUNT_INTEGRATIONS_GITHUB: "/api/account/integrations/github",
  ACCOUNT_INTEGRATIONS_BEGIN: "/api/account/integrations/begin",
  ACCOUNT_INTEGRATIONS_CONNECTED: "/api/account/integrations/connected",
  ACCOUNT_CUSTOM_MCP_SERVERS: "/api/account/custom-mcp-servers",
  ACCOUNT_CUSTOM_MCP_SERVERS_UPDATE: "/api/account/custom-mcp-servers/update",
  ACCOUNT_CUSTOM_MCP_SERVERS_DELETE: "/api/account/custom-mcp-servers/delete",
  ACCOUNT_CUSTOM_MCP_SERVERS_SIGN_IN: "/api/account/custom-mcp-servers/sign-in",
  ACCOUNT_CUSTOM_MCP_SERVERS_BEGIN: "/api/account/custom-mcp-servers/begin",
  ACCOUNT_CUSTOM_MCP_SERVERS_CONNECTED: "/api/account/custom-mcp-servers/connected",
  INBOX: "/api/inbox",
  LATER: LATER_PATH,
  COMPOSER_DRAFTS: "/api/composer-drafts",
  COMPOSER_DRAFT_FILE: "/api/composer-drafts/file",
  SENT: "/api/sent",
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
  LIVE_COMPOSER_DRAFTS: "/api/live/composer-drafts",
  AGENTS: "/api/agents",
  MANAGERS: "/api/managers",
  RUNNER_TOKEN: "/api/agents/runner-token",
  GIT_CREDENTIAL: "/api/agents/git-credential",
  DEVICE_AGENT_DEVICES: "/api/device-agents/devices",
  DEVICE_AGENT_PRESENCE: "/api/device-agents/presence",
  DEVICE_AGENT_LINES: "/api/device-agents/lines",
  DEVICE_AGENT_LINE_CLAIM: "/api/device-agents/lines/claim",
  DEVICE_AGENT_LINE_STEP: "/api/device-agents/lines/step",
  DEVICE_AGENT_REQUESTS: "/api/device-agents/requests",
  DEVICE_AGENT_REQUEST_CLAIM: "/api/device-agents/requests/claim",
  DEVICE_AGENT_SANDBOX_REQUESTS: "/api/device-agents/sandbox-requests",
  DEVICE_AGENT_SANDBOX_REQUEST_CLAIM: "/api/device-agents/sandbox-requests/claim",
  DEVICE_AGENT_SANDBOX_REPORT: "/api/device-agents/sandbox-report",
  DEVICE_AGENT_ENROLL_OWN: "/api/device-agents/devices/enroll",
  DEVICE_AGENT_LEAVE: "/api/device-agents/devices/leave",
  HOST_PAIRING_START: "/api/device-agents/pairing",
  HOST_PAIRING_POLL: "/api/device-agents/pairing/poll",
  HOSTS: "/api/hosts",
  DEVICE_PRESENCE: "/api/hosts/presence",
  HOST_ALLOWED_APPS: "/api/hosts/allowed-apps",
  HOST_APP_ICON: "/api/hosts/app-icon",
  HOST_REMOVE: "/api/hosts/remove",
  MACHINE_CHANGE: "/api/hosts/machine",
  MACHINE_REMOVE: "/api/hosts/machine/remove",
  MACHINE_ASK_ANSWER: "/api/hosts/machine/ask",
  HOST_PAIRING: "/api/hosts/pairing",
  HOST_PAIRING_APPROVE: "/api/hosts/pairing/approve",
  HOST_PAIRING_DENY: "/api/hosts/pairing/deny",
  MACHINE_COMMANDS: "/api/mac-commands",
  MACHINE_COMMAND_CLAIM: "/api/mac-commands/claim",
  MACHINE_COMMANDS_LISTENING: "/api/mac-commands/listening",
  MACHINE_COMMAND_DEVICE: "/api/mac-commands/device",
  MACHINE_COMMAND_DEVICE_SETTINGS: "/api/mac-commands/device/settings",
  MACHINE_COMMAND_DEVICE_APP_LOOKS: "/api/mac-commands/device/app-looks",
  MACHINE_COMMAND_RECORDING: "/api/mac-commands/recording",
  MACHINE_ASK: "/api/mac-commands/asks",
  MACHINE_ASK_CLOSE: "/api/mac-commands/asks/close",
  MACHINE_ASK_LAPSE: "/api/mac-commands/asks/lapse",
  LIVE_MACHINE_COMMANDS: "/api/live/mac-commands",
  AUTOMATIONS: AUTOMATIONS_PATH,
  AUTOMATION_WORKSPACE_RUNS: AUTOMATION_WORKSPACE_RUNS_PATH,
  INSTALLED_SKILLS: "/api/installed-skills",
  MODELS: "/api/models",
  TASKS: TASKS_PATH,
  MEDIA_COMMENT_COUNTS: "/api/media/comments/counts",
  PAGE_COMMENT_COUNTS: "/api/pages/comments/counts",
  REPOSITORY_PINS: REPOSITORY_PINS_PATH,
  TASK_SECTIONS: TASK_SECTIONS_PATH,
  GITHUB_REPOSITORIES: "/api/github/repositories",
  GITHUB_REPOSITORY_TREE: "/api/github/repositories/tree",
  GITHUB_REPOSITORY_FILE: "/api/github/repositories/file",
  GITHUB_REPOSITORY_SKILLS: "/api/github/repositories/skills",
  GITHUB_REPOSITORY_PULL_REQUEST: "/api/github/repositories/pull-request",
  GITHUB_REPOSITORY_ISSUE: "/api/github/repositories/issue",
  LINK_PREVIEW: "/api/link-previews",
  GITHUB_INSTALL: "/api/github/install",
  GITHUB_INSTALLED: "/api/github/installed",
  GITHUB_INSTALLED_AUTHORIZED: "/api/github/installed/authorized",
  GITHUB_CONNECT: "/api/github/connect",
  GITHUB_CONNECT_CLAIM: "/api/github/connect/claim",
  GITHUB_TOKEN: "/api/github/token",
  GITHUB_TOKEN_REPOSITORIES: "/api/github/token-repositories",
  GITHUB_TOKEN_REPOSITORIES_SET: "/api/github/token-repositories/set",
  GITHUB_APP_REPOSITORIES: "/api/github/app-repositories",
  GITHUB_APP_REPOSITORIES_SET: "/api/github/app-repositories/set",
  GITHUB_CONNECTION: "/api/github/connection",
  GITHUB_DISCONNECT: "/api/github/disconnect",
  WORKSPACES: WORKSPACES_PATH,
  WORKSPACE_GITHUB_CONNECT: "/api/workspaces/github/connect",
  WORKSPACE_GITHUB_DISCONNECT: "/api/workspaces/github/disconnect",
  WORKSPACE_GITHUB_MOVE: "/api/workspaces/github/move",
  WORKSPACE_SENTRY_INSTALL: "/api/workspaces/sentry/install",
  WORKSPACE_SENTRY_INSTALLATIONS: "/api/workspaces/sentry/installations",
  WORKSPACE_SENTRY_DISCONNECT: "/api/workspaces/sentry/disconnect",
  WORKSPACE_LINEAR_INSTALL: "/api/workspaces/linear/install",
  WORKSPACE_LINEAR_INSTALLATIONS: "/api/workspaces/linear/installations",
  WORKSPACE_LINEAR_DISCONNECT: "/api/workspaces/linear/disconnect",
  WORKSPACE_ENVIRONMENT: "/api/workspaces/environment",
  WORKSPACE_ENVIRONMENT_DELETE: "/api/workspaces/environment/delete",
  WORKSPACE_ENVIRONMENT_SAVE: "/api/workspaces/environment/save",
  WORKSPACE_SANDBOX_SETUP: "/api/workspaces/sandbox-setup",
  WORKSPACE_SANDBOX_SETUP_INSTALL: "/api/workspaces/sandbox-setup/install",
  WORKSPACE_SANDBOX_SETUP_REPOSITORY: "/api/workspaces/sandbox-setup/repository",
  WORKSPACE_SANDBOX_SETUP_RUN_ACTIONS: "/api/workspaces/sandbox-setup/run-actions",
  WORKSPACE_SANDBOX_SETUP_RUN_ACTION: "/api/workspaces/sandbox-setup/run-action",
  BILLING_STATUS: "/api/workspaces/billing",
  BILLING_MEMBERS: "/api/workspaces/billing/members",
  BILLING_DAILY: "/api/workspaces/billing/daily",
  BILLING_BREAKDOWN: "/api/workspaces/billing/breakdown",
  BILLING_TOKENS: "/api/workspaces/billing/tokens",
  BILLING_ACTIVITY: "/api/workspaces/billing/activity",
  BILLING_SETUP: "/api/workspaces/billing/setup",
  BILLING_PORTAL: "/api/workspaces/billing/portal",
  WORKSPACE_SANDBOX_SIZE: "/api/workspaces/sandbox-size",
  WORKSPACE_SLACK_BOT: "/api/workspaces/slack-bot",
  WORKSPACE_SLACK_BOT_INSTALL: "/api/workspaces/slack-bot/install",
  SLACK_OAUTH_CALLBACK: "/api/slack/oauth/callback",
  WORKSPACE_SLACK_BOT_DISCONNECT: "/api/workspaces/slack-bot/disconnect",
  WORKSPACE_SLACK_BOT_NOTIFICATIONS: "/api/workspaces/slack-bot/notifications",
  WORKSPACE_SLACK_BOT_REPOSITORY: "/api/workspaces/slack-bot/repository",
  WORKSPACE_SLACK_BOT_CHANNEL: "/api/workspaces/slack-bot/channel",
  WORKSPACE_SLACK_BOT_CHANNELS: "/api/workspaces/slack-bot/channels",
  SLACK_CONFIG_TOKEN: "/api/workspaces/slack-config-token",
  SLACK_CONFIG_TOKEN_REMOVE: "/api/workspaces/slack-config-token/remove",
  SLACK_MEMBER_TOKEN: "/api/workspaces/slack-member-token",
  SLACK_MEMBER_TOKEN_CONNECT: "/api/workspaces/slack-member-token/connect",
  SLACK_MEMBER_TOKEN_DISCONNECT: "/api/workspaces/slack-member-token/disconnect",
  SLACK_MANAGER_APP_LIST: "/api/workspaces/slack-manager-app",
  SLACK_MANAGER_APP_CREATE: "/api/workspaces/slack-manager-app/create",
  SLACK_MANAGER_APP_INSTALL_URL: "/api/workspaces/slack-manager-app/install-url",
  SLACK_MANAGER_APP_RENAME: "/api/workspaces/slack-manager-app/rename",
  SENTRY_INSTALLED: "/api/triggers/sentry/installed",
  LINEAR_INSTALLED: "/api/triggers/linear/installed",
  WORKSPACES_RENAME: "/api/workspaces/rename",
  WORKSPACES_SLUG_SET: "/api/workspaces/slug/set",
  WORKSPACES_PHOTO_SET: "/api/workspaces/photo/set",
  WORKSPACES_EXPERIMENT_SET: "/api/workspaces/experiment/set",
  WORKSPACES_PULL_REQUEST_FOOTER_SET: "/api/workspaces/pull-request-footer/set",
  WORKSPACES_MEMBERS: "/api/workspaces/members",
  WORKSPACES_MACHINES: "/api/workspaces/machines",
  WORKSPACES_MEMBERS_REMOVE: "/api/workspaces/members/remove",
  WORKSPACES_MEMBERS_ROLE: "/api/workspaces/members/role",
  WORKSPACES_TRANSFER: "/api/workspaces/transfer",
  WORKSPACES_LEAVE: "/api/workspaces/leave",
  WORKSPACES_DELETE: "/api/workspaces/delete",
  WORKSPACES_INVITATIONS: "/api/workspaces/invitations",
  WORKSPACES_INVITATIONS_BATCH: "/api/workspaces/invitations/batch",
  WORKSPACES_INVITATIONS_CANCEL: "/api/workspaces/invitations/cancel",
  WORKSPACES_INVITATION_OFFER: "/api/workspaces/invitations/offer",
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
