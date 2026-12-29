export const FEATURE_FLAG = {
  DESKTOP_RENDERER_CLIENT: "desktop-renderer-client",
  INBOX_VIEWS: "inbox-views",
  QUIET_TASK_NUDGES: "quiet-task-nudges",
  CHIEF_OF_STAFF_ROUNDS: "chief-of-staff-rounds",
  MESSAGE_FORWARDING: "message-forwarding",
  ACCOUNT_DATABASE: "account-database",
  WEB_WORKER_HOST: "web-worker-host",
  DISCORD_SERVER_TOOLS: "discord-server-tools",
} as const;

export type FeatureFlag = (typeof FEATURE_FLAG)[keyof typeof FEATURE_FLAG];
