import { TASK_REVISION_KEY_ROOT } from "@repo/features/task-wire";
import type { QueryClient } from "@tanstack/react-query";

export const QUERY_ROOT = {
  INVITATION_OFFER: "invitation-offer",
  CONSENT_REQUEST: "consent-request",
  ADMIN: "admin",
  HOST_PAIRING: "host-pairing",
  WORKSPACE_SANDBOX_SIZE: "workspace-sandbox-size",
  WORKSPACE_BILLING_TOKENS: "workspace-billing-tokens",
  WORKSPACE_BILLING_ACTIVITY: "workspace-billing-activity",
  AUTOMATION_RUNS_DAILY: "automation-runs-daily",
  WORKSPACE_MACHINES: "workspace-machines",
  WORKSPACE_SLACK_CHANNELS: "workspace-slack-channels",
  AGENT_VIEWERS: "agent-viewers",
  AGENT_MEMBERS: "agent-members",
  AGENT_ALLOWED_SERVERS: "agent-allowed-servers",
  AGENT_ENVIRONMENT: "agent-environment",
  COMPUTER_USE_STATUS_ASKED: "computer-use-status-asked",
  MENTION_AGENTS: "mention-agents",
  COMPUTER_USE_APPS: "computer-use-apps",
  COMPUTER_USE_APP_ICON: "computer-use-app-icon",
  PERMISSION_ART: "permission-art",
  FOLLOWER_MACHINES: "follower-machines",
  MACHINE_ALLOWED_APPS: "machine-allowed-apps",
  MAC_APP_ICON_ASKED: "mac-app-icon-asked",
  RUNS_ON_PICK: "runs-on-pick",
  INSTALLED_SKILL: "installed-skill",
  CUSTOM_MCP_SERVERS: "custom-mcp-servers",
  INSTALLED_SKILL_PREVIEW: "installed-skill-preview",
  TASK_NEWEST_REVISION: "task-newest-revision",
  WORKSPACE_AGENTS: "workspace-agents",
  AGENT_PART: "agent-part",
  CHAT_VERSIONS: "chat-versions",
  CHAT_SENT: "chat-sent",
  COMMENT_VERSIONS: "comment-versions",
  MESSAGE_PREVIEW: "message-preview",
  GITHUB_EDIT_HISTORY: "github-edit-history",
  EARLY_ACCESS_FEATURES: "early-access-features",
  APP_STATE: "appState",
  LINK_PREVIEW: "link-preview",
  PAGE_SOURCE: "page-source",
  CODE_COLORING: "code-coloring",
  AGENT_PAGE: "agent-page",
  INBOX_ITEM_HOME: "inbox-item-home",
  INBOX_KEPT_WORDS: "inbox-kept-words",
  MESSAGE_SEARCH: "message-search",
  TASK_BY_NUMBER: "task-by-number",
  AGENT_MESSAGES: "agent-messages",
  REPOSITORY_SKILLS: "repository-skills",
  PULL_REQUEST_CHANGES: "pull-request-changes",
  AGENT_PORTS: "agent-ports",
  AGENT_SHARED_PORT: "agent-shared-port",
  AGENT_SHELLS: "agent-shells",
  MAC_RUN_ACTIONS: "mac-run-actions",
  MAC_RESOURCES: "mac-resources",
  TASK_REVISION: TASK_REVISION_KEY_ROOT,
  PICTURE: "picture",
  MEDIA_COMMENT_COUNTS: "media-comment-counts",
  SLACK_EMOJI: "slack-emoji",
  SENT: "sent",
} as const;

const DEVICE_SCOPED_ROOTS: ReadonlySet<string> = new Set<string>([
  QUERY_ROOT.APP_STATE,
  QUERY_ROOT.CODE_COLORING,
  QUERY_ROOT.COMPUTER_USE_APPS,
  QUERY_ROOT.COMPUTER_USE_APP_ICON,
  QUERY_ROOT.PERMISSION_ART,
  QUERY_ROOT.SLACK_EMOJI,
]);

const ACCOUNT_SCOPED_ROOTS: ReadonlySet<unknown> = new Set(
  Object.values(QUERY_ROOT).filter((root) => !DEVICE_SCOPED_ROOTS.has(root)),
);

export function forgetAccountReads(client: QueryClient): Promise<void> {
  return client.resetQueries({ predicate: (query) => ACCOUNT_SCOPED_ROOTS.has(query.queryKey[0]) });
}
