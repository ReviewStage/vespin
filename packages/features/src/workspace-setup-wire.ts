export const WORKSPACE_SETUP_ACTION = {
  LIST: "list",
  ADD: "add",
  CHANGE: "change",
  REMOVE: "remove",
} as const;

export type WorkspaceSetupAction =
  (typeof WORKSPACE_SETUP_ACTION)[keyof typeof WORKSPACE_SETUP_ACTION];

export const WORKSPACE_SETUP_SUBJECT = {
  MEMBERS: "members",
  INVITATIONS: "invitations",
  WORKSPACE_PHOTO: "workspace-photo",
  INTEGRATIONS: "integrations",
  INTEGRATION_TOOLS: "integration-tools",
  SLACK_BOT: "slack-bot",
  SENTRY: "sentry",
  ENVIRONMENT: "environment",
  MCP_SERVERS: "mcp-servers",
  MCP_CLIENTS: "mcp-clients",
  REPOSITORIES: "repositories",
  TOKEN_REPOSITORIES: "token-repositories",
} as const;

export type WorkspaceSetupSubject =
  (typeof WORKSPACE_SETUP_SUBJECT)[keyof typeof WORKSPACE_SETUP_SUBJECT];

export const WORKSPACE_SETUP_KEY = {
  MEMBER_REMOVE: "workspace-member-remove",
  MEMBER_ROLE: "workspace-member-role",
  INVITE: "workspace-invite",
  INVITATION_CANCEL: "workspace-invitation-cancel",
  INTEGRATION_DISCONNECT: "integration-disconnect",
  SENTRY_DISCONNECT: "sentry-disconnect",
  VARIABLE_DELETE: "environment-variable-delete",
  MCP_SERVER_DELETE: "mcp-server-delete",
  MCP_CLIENT_REVOKE: "mcp-client-revoke",
  REPOSITORY_PIN: "repository-pin",
  APP_REPOSITORY: "github-app-repository",
  TOKEN_REPOSITORY: "token-repository",
  SLACK_CHANNEL: "slack-channel",
} as const;

export type WorkspaceSetupKey = (typeof WORKSPACE_SETUP_KEY)[keyof typeof WORKSPACE_SETUP_KEY];
