import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "./integration-wire.js";

/**
 * trigger-catalog.ts -- the integrations an automation may be fired by, the events each delivers, and the words each is named in.
 *
 * An integration trigger is one provider's event, delivered to us by that
 * provider's own app installed on a workspace, and filtered by the fields
 * its events carry. A provider is here only once we can receive its
 * deliveries; the catalog is data, which the wire's schemas, the list's and
 * history's words, and a run's prompt all read, so a provider added later is
 * a row here and a module that receives it, never a new trigger kind.
 */

/** The integrations whose events may fire an automation: each an `INTEGRATION_PROVIDER` that has a trigger source. */
export const TRIGGER_PROVIDER = {
  SENTRY: INTEGRATION_PROVIDER.SENTRY,
  SLACK: INTEGRATION_PROVIDER.SLACK,
} as const;

export type TriggerProvider = (typeof TRIGGER_PROVIDER)[keyof typeof TRIGGER_PROVIDER];

/** The Sentry events an automation listens for. */
export const SENTRY_TRIGGER_EVENT = {
  /** An issue alert rule fired whose action is our integration. */
  ALERT_TRIGGERED: "alert-triggered",
  /** Sentry opened a new issue in a project of the installation. */
  ISSUE_CREATED: "issue-created",
} as const;

export type SentryTriggerEvent = (typeof SENTRY_TRIGGER_EVENT)[keyof typeof SENTRY_TRIGGER_EVENT];

/** The Slack events an automation listens for, delivered by our Slack bot in the channels it is in. */
export const SLACK_TRIGGER_EVENT = {
  /** A person or another app posted a new top-level message in a channel; a thread's reply and our own app's message never are one. */
  MESSAGE_POSTED: "message-posted",
} as const;

export type SlackTriggerEvent = (typeof SLACK_TRIGGER_EVENT)[keyof typeof SLACK_TRIGGER_EVENT];

/** Every provider's events, which a run's firing names whichever provider it came from. */
export type TriggerEvent = SentryTriggerEvent | SlackTriggerEvent;

/** Every event of every provider, as the firing's schema reads them. */
export const TRIGGER_EVENTS: readonly TriggerEvent[] = [
  ...Object.values(SENTRY_TRIGGER_EVENT),
  ...Object.values(SLACK_TRIGGER_EVENT),
];

/** The fields an integration trigger may filter its provider's events by. */
export const INTEGRATION_TRIGGER_FILTER = {
  PROJECT: "project",
  ENVIRONMENT: "environment",
  LEVEL: "level",
  CHANNEL: "channel",
} as const;

export type IntegrationTriggerFilter =
  (typeof INTEGRATION_TRIGGER_FILTER)[keyof typeof INTEGRATION_TRIGGER_FILTER];

/** The levels Sentry gives an event, least severe first. */
export const SENTRY_LEVEL = {
  DEBUG: "debug",
  INFO: "info",
  WARNING: "warning",
  ERROR: "error",
  FATAL: "fatal",
} as const;

export type SentryLevel = (typeof SENTRY_LEVEL)[keyof typeof SENTRY_LEVEL];

/** One field a trigger filters on: its words, and the values it may take where they are a fixed list rather than the developer's own. */
interface TriggerFilterField {
  readonly field: IntegrationTriggerFilter;
  readonly words: string;
  readonly options?: readonly string[];
}

/** One event a provider delivers: its words in a list ("An alert fires"), and the sentence a run's prompt tells the agent what fired it in. */
interface TriggerEventEntry {
  readonly words: string;
  readonly sentence: string;
}

/** One provider as the catalog holds it: its name, its events, and the fields its events filter on. */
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

/** Every provider an automation may be fired by, with its events and filters. */
export const TRIGGER_CATALOG = {
  [TRIGGER_PROVIDER.SENTRY]: {
    name: INTEGRATION_NAME[INTEGRATION_PROVIDER.SENTRY],
    events: {
      [SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED]: {
        words: "an alert fires",
        sentence: "a Sentry alert rule fired",
      },
      [SENTRY_TRIGGER_EVENT.ISSUE_CREATED]: {
        words: "a new issue is created",
        sentence: "Sentry opened a new issue",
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
      },
    },
    filters: SLACK_FILTERS,
  },
} as const satisfies {
  readonly [TRIGGER_PROVIDER.SENTRY]: TriggerProviderEntry<SentryTriggerEvent>;
  readonly [TRIGGER_PROVIDER.SLACK]: TriggerProviderEntry<SlackTriggerEvent>;
};

/** One provider's event as the catalog words it; nothing for an event the provider does not deliver. */
export function triggerEventEntry(
  provider: TriggerProvider,
  event: TriggerEvent,
): TriggerEventEntry | undefined {
  const events: Readonly<Partial<Record<TriggerEvent, TriggerEventEntry>>> =
    TRIGGER_CATALOG[provider].events;

  return events[event];
}
