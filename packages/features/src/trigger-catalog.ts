import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "./integration-wire.js";

export const TRIGGER_PROVIDER = {
  SENTRY: INTEGRATION_PROVIDER.SENTRY,
  SLACK: INTEGRATION_PROVIDER.SLACK,
  LINEAR: INTEGRATION_PROVIDER.LINEAR,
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

export const INTEGRATION_TRIGGER_FILTER = {
  PROJECT: "project",
  ENVIRONMENT: "environment",
  LEVEL: "level",
  CHANNEL: "channel",
  TEAM: "team",
  LABEL: "label",
  STATUS: "status",
} as const;

export type IntegrationTriggerFilter =
  (typeof INTEGRATION_TRIGGER_FILTER)[keyof typeof INTEGRATION_TRIGGER_FILTER];

export const SENTRY_LEVEL = {
  DEBUG: "debug",
  INFO: "info",
  WARNING: "warning",
  ERROR: "error",
  FATAL: "fatal",
} as const;

export type SentryLevel = (typeof SENTRY_LEVEL)[keyof typeof SENTRY_LEVEL];

interface TriggerFilterField {
  readonly field: IntegrationTriggerFilter;
  readonly words: string;
  readonly options?: readonly string[];
}

interface TriggerEventEntry {
  readonly words: string;
  readonly sentence: string;
  readonly filters: readonly IntegrationTriggerFilter[];
}

export interface TriggerProviderEntry<Event extends string> {
  readonly name: string;
  readonly events: Readonly<Record<Event, TriggerEventEntry>>;
  readonly filters: readonly TriggerFilterField[];
}

const SENTRY_FILTERS: readonly TriggerFilterField[] = [
  { field: INTEGRATION_TRIGGER_FILTER.PROJECT, words: "Projects" },
  { field: INTEGRATION_TRIGGER_FILTER.ENVIRONMENT, words: "Environments" },
  {
    field: INTEGRATION_TRIGGER_FILTER.LEVEL,
    words: "Levels",
    options: Object.values(SENTRY_LEVEL),
  },
];

const SLACK_FILTERS: readonly TriggerFilterField[] = [
  { field: INTEGRATION_TRIGGER_FILTER.CHANNEL, words: "Channels" },
];

const LINEAR_FILTERS: readonly TriggerFilterField[] = [
  { field: INTEGRATION_TRIGGER_FILTER.TEAM, words: "Teams" },
  { field: INTEGRATION_TRIGGER_FILTER.LABEL, words: "Labels" },
  { field: INTEGRATION_TRIGGER_FILTER.STATUS, words: "Statuses" },
];

const LINEAR_ISSUE_FILTERS = [
  INTEGRATION_TRIGGER_FILTER.TEAM,
  INTEGRATION_TRIGGER_FILTER.LABEL,
  INTEGRATION_TRIGGER_FILTER.STATUS,
] as const;

export const TRIGGER_CATALOG = {
  [TRIGGER_PROVIDER.SENTRY]: {
    name: INTEGRATION_NAME[INTEGRATION_PROVIDER.SENTRY],
    events: {
      [SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED]: {
        words: "an alert fires",
        sentence: "a Sentry alert rule fired",
        filters: [
          INTEGRATION_TRIGGER_FILTER.PROJECT,
          INTEGRATION_TRIGGER_FILTER.ENVIRONMENT,
          INTEGRATION_TRIGGER_FILTER.LEVEL,
        ],
      },
      [SENTRY_TRIGGER_EVENT.ISSUE_CREATED]: {
        words: "a new issue is created",
        sentence: "Sentry opened a new issue",
        filters: [INTEGRATION_TRIGGER_FILTER.PROJECT, INTEGRATION_TRIGGER_FILTER.LEVEL],
      },
    },
    filters: SENTRY_FILTERS,
  },
  [TRIGGER_PROVIDER.SLACK]: {
    name: INTEGRATION_NAME[INTEGRATION_PROVIDER.SLACK],
    events: {
      [SLACK_TRIGGER_EVENT.MESSAGE_POSTED]: {
        words: "a message is posted",
        sentence: "a new message was posted in a Slack channel",
        filters: [INTEGRATION_TRIGGER_FILTER.CHANNEL],
      },
    },
    filters: SLACK_FILTERS,
  },
  [TRIGGER_PROVIDER.LINEAR]: {
    name: INTEGRATION_NAME[INTEGRATION_PROVIDER.LINEAR],
    events: {
      [LINEAR_TRIGGER_EVENT.ISSUE_CREATED]: {
        words: "an issue is created",
        sentence: "a Linear issue was created",
        filters: LINEAR_ISSUE_FILTERS,
      },
      [LINEAR_TRIGGER_EVENT.ISSUE_ASSIGNED]: {
        words: "an issue is assigned",
        sentence: "a Linear issue was assigned",
        filters: LINEAR_ISSUE_FILTERS,
      },
      [LINEAR_TRIGGER_EVENT.ISSUE_LABELED]: {
        words: "a label is added",
        sentence: "a label was added to a Linear issue",
        filters: LINEAR_ISSUE_FILTERS,
      },
      [LINEAR_TRIGGER_EVENT.ISSUE_STATUS_CHANGED]: {
        words: "an issue's status changes",
        sentence: "a Linear issue's status changed",
        filters: LINEAR_ISSUE_FILTERS,
      },
      [LINEAR_TRIGGER_EVENT.COMMENT_CREATED]: {
        words: "a comment is added",
        sentence: "a comment was added to a Linear issue",
        filters: [INTEGRATION_TRIGGER_FILTER.TEAM],
      },
    },
    filters: LINEAR_FILTERS,
  },
} as const satisfies {
  readonly [TRIGGER_PROVIDER.SENTRY]: TriggerProviderEntry<SentryTriggerEvent>;
  readonly [TRIGGER_PROVIDER.SLACK]: TriggerProviderEntry<SlackTriggerEvent>;
  readonly [TRIGGER_PROVIDER.LINEAR]: TriggerProviderEntry<LinearTriggerEvent>;
};

export function triggerEventEntry(
  provider: TriggerProvider,
  event: TriggerEvent,
): TriggerEventEntry | undefined {
  const events: Readonly<Partial<Record<TriggerEvent, TriggerEventEntry>>> =
    TRIGGER_CATALOG[provider].events;

  return events[event];
}

export function triggerEventFilters(
  provider: TriggerProvider,
  event: TriggerEvent,
): readonly IntegrationTriggerFilter[] {
  return triggerEventEntry(provider, event)?.filters ?? [];
}
