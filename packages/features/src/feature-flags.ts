export const FEATURE_FLAG = {
  DESKTOP_HOST_PROCESS: "desktop-host-process",
  INBOX_VIEWS: "inbox-views",
  QUIET_TASK_NUDGES: "quiet-task-nudges",
  CHIEF_OF_STAFF_ROUNDS: "chief-of-staff-rounds",
  MESSAGE_FORWARDING: "message-forwarding",
  ACCOUNT_DATABASE: "account-database",
  WEB_WORKER_HOST: "web-worker-host",
  DISCORD_SERVER_TOOLS: "discord-server-tools",
  PARALLEL_MANAGER_TURNS: "parallel-manager-turns",
} as const;

export type FeatureFlag = (typeof FEATURE_FLAG)[keyof typeof FEATURE_FLAG];
