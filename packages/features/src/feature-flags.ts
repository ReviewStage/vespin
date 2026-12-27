export const FEATURE_FLAG = {
  DESKTOP_RENDERER_CLIENT: "desktop-renderer-client",
  INBOX_VIEWS: "inbox-views",
  QUIET_TASK_NUDGES: "quiet-task-nudges",
  CHIEF_OF_STAFF_ROUNDS: "chief-of-staff-rounds",
  MESSAGE_FORWARDING: "message-forwarding",
  DISCORD_SERVER_TOOLS: "discord-server-tools",
  PARALLEL_MANAGER_TURNS: "parallel-manager-turns",
} as const;

export type FeatureFlag = (typeof FEATURE_FLAG)[keyof typeof FEATURE_FLAG];
