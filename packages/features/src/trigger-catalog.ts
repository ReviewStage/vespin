import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "./integration-wire.js";

export const TRIGGER_PROVIDER = {
  SENTRY: INTEGRATION_PROVIDER.SENTRY,
  SLACK: INTEGRATION_PROVIDER.SLACK,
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

export type TriggerEvent = SentryTriggerEvent | SlackTriggerEvent;

export const TRIGGER_EVENTS: readonly TriggerEvent[] = [
  ...Object.values(SENTRY_TRIGGER_EVENT),
  ...Object.values(SLACK_TRIGGER_EVENT),
];

export const INTEGRATION_TRIGGER_FILTER = {
  PROJECT: "project",
  ENVIRONMENT: "environment",
  LEVEL: "level",
  CHANNEL: "channel",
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
} as const satisfies {
  readonly [TRIGGER_PROVIDER.SENTRY]: TriggerProviderEntry<SentryTriggerEvent>;
  readonly [TRIGGER_PROVIDER.SLACK]: TriggerProviderEntry<SlackTriggerEvent>;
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
