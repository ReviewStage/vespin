export const TRIGGER_PROVIDER = {
  SENTRY: "sentry",
  SLACK: "slack",
  LINEAR: "linear",
} as const;

export type TriggerProvider = (typeof TRIGGER_PROVIDER)[keyof typeof TRIGGER_PROVIDER];

export const SENTRY_TRIGGER_EVENT = {
  ALERT_TRIGGERED: "alert-triggered",
  ISSUE_CREATED: "issue-created",
} as const;

export type SentryTriggerEvent = (typeof SENTRY_TRIGGER_EVENT)[keyof typeof SENTRY_TRIGGER_EVENT];

export const SLACK_TRIGGER_EVENT = {
  MESSAGE_POSTED: "message-posted",
} as const;

export type SlackTriggerEvent = (typeof SLACK_TRIGGER_EVENT)[keyof typeof SLACK_TRIGGER_EVENT];

export const LINEAR_TRIGGER_EVENT = {
  ISSUE_CREATED: "issue-created",
  ISSUE_ASSIGNED: "issue-assigned",
  ISSUE_LABELED: "issue-labeled",
  ISSUE_STATUS_CHANGED: "issue-status-changed",
  COMMENT_CREATED: "comment-created",
} as const;

export type LinearTriggerEvent = (typeof LINEAR_TRIGGER_EVENT)[keyof typeof LINEAR_TRIGGER_EVENT];

export type TriggerEvent = SentryTriggerEvent | SlackTriggerEvent | LinearTriggerEvent;

export const TRIGGER_EVENTS: readonly TriggerEvent[] = [
  ...new Set<TriggerEvent>([
    ...Object.values(SENTRY_TRIGGER_EVENT),
    ...Object.values(SLACK_TRIGGER_EVENT),
    ...Object.values(LINEAR_TRIGGER_EVENT),
  ]),
];

export const SENTRY_LEVEL = {
  DEBUG: "debug",
  INFO: "info",
  WARNING: "warning",
  ERROR: "error",
  FATAL: "fatal",
} as const;

export type SentryLevel = (typeof SENTRY_LEVEL)[keyof typeof SENTRY_LEVEL];
