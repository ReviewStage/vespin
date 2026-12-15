export const FEATURE_FLAG = {
  DESKTOP_RENDERER_CLIENT: "desktop-renderer-client",
  INBOX_VIEWS: "inbox-views",
  SUGGESTED_REPLIES: "suggested-replies",
  QUIET_TASK_NUDGES: "quiet-task-nudges",
  CHIEF_OF_STAFF_ROUNDS: "chief-of-staff-rounds",
  MESSAGE_FORWARDING: "message-forwarding",
  DURABLE_AFTER_TURN_CLOUD: "durable-after-turn-cloud",
  DURABLE_AFTER_TURN_MAC: "durable-after-turn-mac",
} as const;

export type FeatureFlag = (typeof FEATURE_FLAG)[keyof typeof FEATURE_FLAG];
