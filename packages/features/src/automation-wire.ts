import {
  arrayReadingKnown,
  itemKind,
  literalsReadingLegacy,
  literalsReadingUnknown,
  optionalReadingUnknown,
  readingUnknownAs,
} from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  agentFailureSchema,
  agentRunsOnRequestSchema,
  agentStatusSchema,
  disabledServersSchema,
} from "./agent-wire.js";
import { AUTOMATION_PRESET } from "./automation-preset-name.js";
import { githubRepositoryFullNameSchema } from "./github-repositories-wire.js";
import { modelChoiceSchema } from "./models-wire.js";
import { chosenIdSchema, countedNumber, wireUuidSchema } from "./service-wire.js";
import {
  SENTRY_LEVEL,
  SENTRY_TRIGGER_EVENT,
  SLACK_TRIGGER_EVENT,
  TRIGGER_EVENTS,
  TRIGGER_PROVIDER,
} from "./trigger-catalog.js";

/**
 * automation-wire.ts -- an automation as the service keeps it: what fires it, what it starts, the guards on how often, and each run it made.
 *
 * An automation belongs to the account that made it and works on one of its
 * tasks: when its trigger fires, the service starts a coding agent on the
 * task's repository with the automation's prompt as the agent's prompt, the
 * firing described beneath it, exactly as a developer's own Start with a
 * task would. A trigger is a schedule, a cron expression or one date and
 * time read in an IANA time zone, or an event of the task's repository our GitHub App is
 * told of, filtered by label or branch, a call to the automation's own
 * webhook address, or an event of an integration installed on the
 * automation's workspace (`trigger-catalog.ts`), filtered by its fields. Every firing is a run, kept whether it started an agent,
 * was held back by a guard, or failed to start, so the history says why an
 * automation did or did not act. The shapes here are what the store keeps
 * as JSON (`packages/database/src/schemas/automation.ts`) and what the
 * routes answer, declared once.
 */

export const AUTOMATION_BOUNDS = {
  /** The most characters an automation's name may spell. */
  MAX_NAME_CHARS: 80,
  /** The most characters of a prompt: under a coding agent's prompt bound, with room for what we add about the firing. */
  MAX_PROMPT_CHARS: 12_000,
  /** The most characters of a cron expression. */
  MAX_CRON_CHARS: 120,
  /** The most characters of an IANA time zone name. */
  MAX_TIMEZONE_CHARS: 64,
  /** The most labels, branches, or tags a GitHub trigger filters on. */
  MAX_FILTER_VALUES: 10,
  /** The most characters of one label, branch, or tag a filter names. */
  MAX_FILTER_VALUE_CHARS: 100,
  /** The most repositories one automation's runs work in; a run starts in the first until full multi-repo. */
  MAX_REPOSITORIES: 10,
  /** The most agents one automation may have at work at once. */
  MAX_CONCURRENT_RUNS: 5,
  /** The most runs one automation may start in a day. */
  MAX_DAILY_RUNS: 50,
  /** The most characters of a "Run now" key. */
  MAX_KEY_CHARS: 128,
  /** The most runs one history read answers. */
  MAX_RUNS_READ: 100,
  /** The longest an integration trigger waits before the same subject fires it again, in hours: a week. */
  MAX_SUBJECT_COOLDOWN_HOURS: 168,
} as const;

/** What fires an automation. */
export const AUTOMATION_TRIGGER = {
  /** A cron schedule, or one date and time, in a time zone, fired by Vercel Schedules (`automation-cadence.ts`). */
  SCHEDULE: "schedule",
  /** An event of the task's repository, delivered by our GitHub App's webhook. */
  GITHUB: "github",
  /** A POST to the automation's own secret address. */
  WEBHOOK: "webhook",
  /** An event of an integration installed on the automation's workspace (`trigger-catalog.ts`). */
  INTEGRATION: "integration",
} as const;

export type AutomationTriggerKind = (typeof AUTOMATION_TRIGGER)[keyof typeof AUTOMATION_TRIGGER];

/** The repository events a GitHub trigger listens for. */
export const GITHUB_TRIGGER_EVENT = {
  PULL_REQUEST_OPENED: "pull-request-opened",
  PULL_REQUEST_LABELED: "pull-request-labeled",
  /** A pull request ready for review opened, reopened, marked ready, or pushed to: what a review runs on. */
  PULL_REQUEST_UPDATED: "pull-request-updated",
  ISSUE_OPENED: "issue-opened",
  ISSUE_LABELED: "issue-labeled",
  /** A check suite on a branch completed without passing. */
  CHECK_FAILED: "check-failed",
  /** Commits pushed to a branch. */
  PUSH: "push",
  /** A pull request merged into its base. */
  PULL_REQUEST_MERGED: "pull-request-merged",
  /** A release published, a prerelease among them where the trigger asks. */
  RELEASE_PUBLISHED: "release-published",
} as const;

export type GitHubTriggerEvent = (typeof GITHUB_TRIGGER_EVENT)[keyof typeof GITHUB_TRIGGER_EVENT];

/** What an automation starts when it fires. */
export const AUTOMATION_ACTION = {
  /** An agent on the task's repository, handed the prompt as its task. */
  AGENT: "agent",
} as const;

const nameSchema = EffectSchema.Trim.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(AUTOMATION_BOUNDS.MAX_NAME_CHARS),
);

const filterValuesSchema = EffectSchema.Array(
  EffectSchema.Trim.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(AUTOMATION_BOUNDS.MAX_FILTER_VALUE_CHARS),
  ),
).check(EffectSchema.isMaxLength(AUTOMATION_BOUNDS.MAX_FILTER_VALUES));

/** A schedule's zone: an IANA name, read where the schedule is (`automation-schedule.ts`). */
const scheduleTimezoneSchema = EffectSchema.Trim.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(AUTOMATION_BOUNDS.MAX_TIMEZONE_CHARS),
);

/**
 * A repeating schedule: five-field cron, read in the IANA zone named, so "9
 * every weekday" stays nine o'clock across a daylight-saving change.
 */
const cronScheduleTriggerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(AUTOMATION_TRIGGER.SCHEDULE),
  cron: EffectSchema.Trim.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(AUTOMATION_BOUNDS.MAX_CRON_CHARS),
  ),
  timezone: scheduleTimezoneSchema,
});

/**
 * A schedule that runs once: a date and a time of day, `YYYY-MM-DDTHH:mm`
 * with no offset, read as the wall clock of the IANA zone named, as Vercel
 * Schedules reads a one-time schedule's `at`.
 */
const onceScheduleTriggerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(AUTOMATION_TRIGGER.SCHEDULE),
  at: EffectSchema.String.check(EffectSchema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u)),
  timezone: scheduleTimezoneSchema,
});

/**
 * A schedule: cron that repeats, or one date and time it runs at once, each
 * read in the zone it names. Whether the expression parses, the date is a
 * real one, and the zone exists is the schedule module's check
 * (`automation-schedule.ts` beside this module), since it is the one that
 * reads them. Note that the one-time form is a member beside the cron form
 * rather than a field of it, because a client before it, reading a row it
 * does not know, leaves that row out (`live-read.ts`) and keeps reading the
 * cron automations beside it.
 */
export const scheduleTriggerSchema = EffectSchema.Union([
  cronScheduleTriggerSchema,
  onceScheduleTriggerSchema,
]);

/** A schedule, repeating or once. */
export type ScheduleTrigger = typeof scheduleTriggerSchema.Type;

/** A schedule that runs once, at its date and time. */
export type OnceScheduleTrigger = typeof onceScheduleTriggerSchema.Type;

/** Whether a schedule runs once rather than on a cron. */
export function scheduleRunsOnce(schedule: ScheduleTrigger): schedule is OnceScheduleTrigger {
  return "at" in schedule;
}

/** Who caused a GitHub event, as a trigger chooses whose events fire it. */
export const GITHUB_SENDER = {
  /** A person's own account. */
  PEOPLE: "people",
  /** Our coding agents: our GitHub App, and a developer an agent opening its pull request from an agent's branch writes as. */
  APP_AGENTS: "app-agents",
  /** Any other App or bot account: Dependabot, Renovate, and their like. */
  OTHER_BOTS: "other-bots",
} as const;

export type GitHubSender = (typeof GITHUB_SENDER)[keyof typeof GITHUB_SENDER];

/** The moments of a pull request a `pull-request-updated` trigger may fire on. */
export const PULL_REQUEST_MOMENT = {
  /** Opened, or reopened. */
  OPENED: "opened",
  /** A draft marked ready for review. */
  READY: "ready",
  /** New commits pushed to it. */
  PUSHED: "pushed",
} as const;

export type PullRequestMoment = (typeof PULL_REQUEST_MOMENT)[keyof typeof PULL_REQUEST_MOMENT];

/** Whose events a trigger hears where it names none: people's alone, so no automation hears its own agents unasked. */
export const GITHUB_DEFAULT_SENDERS: readonly GitHubSender[] = [GITHUB_SENDER.PEOPLE];

/** The moments a `pull-request-updated` trigger fires on where it names none: every one. */
export const PULL_REQUEST_DEFAULT_MOMENTS: readonly PullRequestMoment[] =
  Object.values(PULL_REQUEST_MOMENT);

/**
 * An event of the automation's repositories. `labels` keeps a labeled
 * event to those labels, `branches` an event to those branches (a pull
 * request's base, a push's or a check's branch), and `tags` a release to
 * those tags; an empty or absent list keeps nothing out. `defaultBranch`
 * keeps it to the repository's default branch, whatever it is called, as
 * GitHub's delivery names it; beside `branches`, an event on either is
 * kept. `senders` says whose events fire it, people's alone where absent
 * (for a merged pull request, whose pull request it is); `moments` which
 * moments of a pull request an update fires on, every one where absent. A
 * draft pull request fires it only where `drafts` is true, one from a fork
 * only where `forks` is, and a prerelease only where `prereleases` is.
 */
export const githubTriggerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(AUTOMATION_TRIGGER.GITHUB),
  event: EffectSchema.Literals(Object.values(GITHUB_TRIGGER_EVENT)),
  labels: EffectSchema.optionalKey(filterValuesSchema),
  branches: EffectSchema.optionalKey(filterValuesSchema),
  defaultBranch: EffectSchema.optionalKey(EffectSchema.Boolean),
  senders: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.Literals(Object.values(GITHUB_SENDER))),
  ),
  moments: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.Literals(Object.values(PULL_REQUEST_MOMENT))),
  ),
  drafts: EffectSchema.optionalKey(EffectSchema.Boolean),
  forks: EffectSchema.optionalKey(EffectSchema.Boolean),
  tags: EffectSchema.optionalKey(filterValuesSchema),
  prereleases: EffectSchema.optionalKey(EffectSchema.Boolean),
});

/** A call to the automation's own address; the secret that admits it is the store's, never on this wire. */
const webhookTriggerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(AUTOMATION_TRIGGER.WEBHOOK),
});

/**
 * What a Sentry trigger keeps its events to: within a field any value
 * named matches, across fields every one named must, and an empty or
 * absent field keeps nothing out.
 */
const sentryTriggerFiltersSchema = EffectSchema.Struct({
  project: EffectSchema.optionalKey(filterValuesSchema),
  environment: EffectSchema.optionalKey(filterValuesSchema),
  level: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.Literals(Object.values(SENTRY_LEVEL))).check(
      EffectSchema.isMaxLength(AUTOMATION_BOUNDS.MAX_FILTER_VALUES),
    ),
  ),
});

/**
 * An event of the Sentry organization installed on the automation's
 * workspace; only deliveries from that workspace's installation fire it.
 */
export const sentryTriggerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(AUTOMATION_TRIGGER.INTEGRATION),
  provider: EffectSchema.Literal(TRIGGER_PROVIDER.SENTRY),
  event: EffectSchema.Literals(Object.values(SENTRY_TRIGGER_EVENT)),
  filters: EffectSchema.optionalKey(sentryTriggerFiltersSchema),
});

/**
 * What a Slack trigger keeps its messages to: the channels named, each by
 * its name (with or without its `#`) or its id; none named is every channel
 * the bot is in.
 */
const slackTriggerFiltersSchema = EffectSchema.Struct({
  channel: EffectSchema.optionalKey(filterValuesSchema),
});

/**
 * A new top-level message in a channel of the Slack team the automation's
 * workspace connected its bot to; only a channel the bot is in is heard.
 */
export const slackTriggerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(AUTOMATION_TRIGGER.INTEGRATION),
  provider: EffectSchema.Literal(TRIGGER_PROVIDER.SLACK),
  event: EffectSchema.Literals(Object.values(SLACK_TRIGGER_EVENT)),
  filters: EffectSchema.optionalKey(slackTriggerFiltersSchema),
});

/** What a trigger stored before the app was named `app` names our agents by among its senders. */
const LEGACY_APP_AGENTS = "luke-agents";

/**
 * A GitHub trigger as a row stores it or a client sends it. Note that its
 * senders read `luke-agents`, which triggers saved before the app was named
 * `app` hold, as our agents (a legacy read), while the agent's tool is shown
 * `githubTriggerSchema`, which names today's words alone.
 */
const storedGithubTriggerSchema = EffectSchema.Struct({
  ...githubTriggerSchema.fields,
  senders: EffectSchema.optionalKey(
    EffectSchema.Array(
      literalsReadingLegacy(
        Object.values(GITHUB_SENDER),
        LEGACY_APP_AGENTS,
        GITHUB_SENDER.APP_AGENTS,
      ),
    ),
  ),
});

export const automationTriggerSchema = EffectSchema.Union([
  ...scheduleTriggerSchema.members,
  storedGithubTriggerSchema,
  webhookTriggerSchema,
  sentryTriggerSchema,
  slackTriggerSchema,
]);

export type AutomationTrigger = typeof automationTriggerSchema.Type;

/**
 * A GitHub trigger as an answer reads it: an event this build does not know
 * is a trigger it does not know, and a sender or a moment it does not know
 * is left out of its list.
 */
const githubTriggerReadSchema = EffectSchema.Struct({
  ...storedGithubTriggerSchema.fields,
  event: itemKind(githubTriggerSchema.fields.event),
  senders: EffectSchema.optionalKey(
    arrayReadingKnown(storedGithubTriggerSchema.fields.senders.schema.value),
  ),
  moments: EffectSchema.optionalKey(
    arrayReadingKnown(githubTriggerSchema.fields.moments.schema.value),
  ),
});

/**
 * A Sentry trigger as an answer reads it: a provider or an event this build
 * does not know is a trigger it does not know, and a level it does not know
 * is left out of its filter.
 */
const sentryTriggerReadSchema = EffectSchema.Struct({
  ...sentryTriggerSchema.fields,
  provider: itemKind(sentryTriggerSchema.fields.provider),
  event: itemKind(sentryTriggerSchema.fields.event),
  filters: EffectSchema.optionalKey(
    EffectSchema.Struct({
      ...sentryTriggerFiltersSchema.fields,
      level: EffectSchema.optionalKey(
        arrayReadingKnown(EffectSchema.Literals(Object.values(SENTRY_LEVEL))),
      ),
    }),
  ),
});

/** A Slack trigger as an answer reads it: a provider or an event this build does not know is a trigger it does not know. */
const slackTriggerReadSchema = EffectSchema.Struct({
  ...slackTriggerSchema.fields,
  provider: itemKind(slackTriggerSchema.fields.provider),
  event: itemKind(slackTriggerSchema.fields.event),
});

/**
 * A trigger as an answer reads it; one this build does not know reads as a
 * webhook's, which names nothing to misread and fires only when called. Note
 * that the editor sends a trigger only where it changed, so the fallback is
 * never written back unasked. Note too that a schedule's kind is marked as
 * the trigger's (`itemKind`), because its two forms share the word, so the
 * kind alone tells no member apart and would otherwise read as a set of its own.
 */
export const automationTriggerReadSchema = readingUnknownAs(
  EffectSchema.Union([
    EffectSchema.Struct({
      ...cronScheduleTriggerSchema.fields,
      kind: itemKind(cronScheduleTriggerSchema.fields.kind),
    }),
    EffectSchema.Struct({
      ...onceScheduleTriggerSchema.fields,
      kind: itemKind(onceScheduleTriggerSchema.fields.kind),
    }),
    githubTriggerReadSchema,
    webhookTriggerSchema,
    sentryTriggerReadSchema,
    slackTriggerReadSchema,
  ]),
  { kind: AUTOMATION_TRIGGER.WEBHOOK },
);

/** A trigger on an integration's event, whichever the provider. */
export type IntegrationTrigger = Extract<
  AutomationTrigger,
  { kind: typeof AUTOMATION_TRIGGER.INTEGRATION }
>;

/**
 * What an integration trigger filters its events by, every provider's
 * fields together: each provider's trigger holds only its own, and reads
 * as this wherever its filters are matched or edited.
 */
export type IntegrationTriggerFilters = typeof sentryTriggerFiltersSchema.Type &
  typeof slackTriggerFiltersSchema.Type;

/** An agent handed the prompt as its task, on the model and effort named, or the account's default, with the MCP servers named switched off. */
const agentActionSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(AUTOMATION_ACTION.AGENT),
  prompt: EffectSchema.Trim.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(AUTOMATION_BOUNDS.MAX_PROMPT_CHARS),
  ),
  choice: EffectSchema.optionalKey(modelChoiceSchema),
  /** The owner's connected MCP servers a run's new agent is not handed; every one is, where none are named. */
  disabledServers: EffectSchema.optionalKey(disabledServersSchema),
});

export const automationActionSchema = agentActionSchema;

export type AutomationAction = typeof automationActionSchema.Type;

/** An action as JSON holds it, before its servers are read against the providers this build knows. */
export type AutomationActionJson = typeof automationActionSchema.Encoded;

/**
 * The limits an automation once ran under: agents at work at once, runs a
 * day, and an integration subject's cooldown. Nothing enforces them since
 * every firing starts its run; they stay on the wire, stored and sent,
 * because released clients read and write them, until every client is
 * released past that (AGENTS.md's "Breaking the hosted wire").
 */
export const automationGuardsSchema = EffectSchema.Struct({
  maxConcurrentRuns: EffectSchema.Int.check(
    EffectSchema.isBetween({ minimum: 1, maximum: AUTOMATION_BOUNDS.MAX_CONCURRENT_RUNS }),
  ),
  dailyRunCap: EffectSchema.Int.check(
    EffectSchema.isBetween({ minimum: 1, maximum: AUTOMATION_BOUNDS.MAX_DAILY_RUNS }),
  ),
  subjectCooldownHours: EffectSchema.optionalKey(
    EffectSchema.Int.check(
      EffectSchema.isBetween({
        minimum: 1,
        maximum: AUTOMATION_BOUNDS.MAX_SUBJECT_COOLDOWN_HOURS,
      }),
    ),
  ),
});

export type AutomationGuards = typeof automationGuardsSchema.Type;

/** The guards an automation gets where its maker names none: one agent at a time, ten a day. */
export const AUTOMATION_DEFAULT_GUARDS: AutomationGuards = {
  maxConcurrentRuns: 1,
  dailyRunCap: 10,
};

/** Who an automation belongs to: its owner alone, or the workspace it was made in. */
export const AUTOMATION_SCOPE = {
  /** Its creator's: only they see and change it; the workspace's owners and admins see and pause it. */
  PERSONAL: "personal",
  /** The workspace's: every member sees, runs, and pauses it; its creator, owners, and admins change it. */
  WORKSPACE: "workspace",
} as const;

export type AutomationScope = (typeof AUTOMATION_SCOPE)[keyof typeof AUTOMATION_SCOPE];

/** The groups the list stands its rows in, each folding as the sidebar's groups do: each owner's, then Finished. */
export const AUTOMATION_LIST_GROUP = {
  ...AUTOMATION_SCOPE,
  FINISHED: "finished",
} as const;

export type AutomationListGroup =
  (typeof AUTOMATION_LIST_GROUP)[keyof typeof AUTOMATION_LIST_GROUP];

export const automationScopeSchema = EffectSchema.Literals(Object.values(AUTOMATION_SCOPE));

/** Where an automation's run lands. */
export const AUTOMATION_TARGET = {
  /** A fresh agent each run. */
  NEW_AGENT: "new-agent",
  /** A follow-up to one chosen agent each run. */
  SAME_AGENT: "same-agent",
} as const;

export type AutomationTargetKind = (typeof AUTOMATION_TARGET)[keyof typeof AUTOMATION_TARGET];

export const automationTargetKindSchema = EffectSchema.Literals(Object.values(AUTOMATION_TARGET));

/**
 * Where a run lands: a new agent, or the one agent every run continues,
 * null until the first run starts it and the automation keeps it, as it
 * keeps a fresh one in place of an agent gone since.
 */
const automationTargetSchema = EffectSchema.Union([
  EffectSchema.Struct({ kind: EffectSchema.Literal(AUTOMATION_TARGET.NEW_AGENT) }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(AUTOMATION_TARGET.SAME_AGENT),
    agentId: EffectSchema.NullOr(wireUuidSchema),
  }),
]);

export type AutomationTarget = typeof automationTargetSchema.Type;

/** The list's suggestion an automation was made from (`automation-presets.ts`). */
const automationPresetSchema = EffectSchema.Literals(Object.values(AUTOMATION_PRESET));

/** Where a run came from, beyond the automation's own trigger. */
export const AUTOMATION_FIRING = {
  ...AUTOMATION_TRIGGER,
  /** The developer's own "Run now", whatever the trigger is. */
  MANUAL: "manual",
} as const;

/**
 * What fired a run, in brief: the instant a schedule was due, the GitHub
 * event with the issue, pull request, or release it names, a webhook call with how
 * large its body was, an integration's event with the subject it is about
 * (a Sentry issue, a Slack message), or a "Run now" with who asked for it. Only what the
 * run's history shows is kept; a webhook's body reaches the agent's prompt
 * and is kept nowhere else here.
 */
export const automationFiringSchema = EffectSchema.Union([
  EffectSchema.Struct({
    kind: EffectSchema.Literal(AUTOMATION_FIRING.SCHEDULE),
    /** The instant the schedule was due, in epoch milliseconds. */
    dueAt: EffectSchema.Number,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(AUTOMATION_FIRING.GITHUB),
    event: EffectSchema.Literals(Object.values(GITHUB_TRIGGER_EVENT)),
    repository: EffectSchema.String,
    /** The issue's or pull request's number, where the event names one. */
    number: EffectSchema.optionalKey(EffectSchema.Int),
    title: EffectSchema.optionalKey(EffectSchema.String),
    branch: EffectSchema.optionalKey(EffectSchema.String),
    /** A release's tag, where the event is a release. */
    tag: EffectSchema.optionalKey(EffectSchema.String),
    url: EffectSchema.optionalKey(EffectSchema.String),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(AUTOMATION_FIRING.WEBHOOK),
    bytes: EffectSchema.Int,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(AUTOMATION_FIRING.INTEGRATION),
    provider: EffectSchema.Literals(Object.values(TRIGGER_PROVIDER)),
    event: EffectSchema.Literals(TRIGGER_EVENTS),
    /** What the event is about, by the provider's own id (a Sentry issue's, a Slack message's), which the cooldown keys on. */
    subject: EffectSchema.Struct({
      id: EffectSchema.String,
      title: EffectSchema.optionalKey(EffectSchema.String),
      url: EffectSchema.optionalKey(EffectSchema.String),
    }),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(AUTOMATION_FIRING.MANUAL),
    /** The member who asked for the run; absent on a run recorded before it was kept. */
    userId: EffectSchema.optionalKey(EffectSchema.String),
  }),
]);

export type AutomationFiring = typeof automationFiringSchema.Type;

const [
  scheduleFiringSchema,
  githubFiringSchema,
  webhookFiringSchema,
  integrationFiringSchema,
  manualFiringSchema,
] = automationFiringSchema.members;

/**
 * A firing as an answer reads it; one of a kind, a GitHub event, or an
 * integration's provider or event this build does not know reads as a "Run
 * now" by no one named, which says nothing it cannot know.
 */
export const automationFiringReadSchema = readingUnknownAs(
  EffectSchema.Union([
    scheduleFiringSchema,
    EffectSchema.Struct({
      ...githubFiringSchema.fields,
      event: itemKind(githubFiringSchema.fields.event),
    }),
    webhookFiringSchema,
    EffectSchema.Struct({
      ...integrationFiringSchema.fields,
      provider: itemKind(integrationFiringSchema.fields.provider),
      event: itemKind(integrationFiringSchema.fields.event),
    }),
    manualFiringSchema,
  ]),
  { kind: AUTOMATION_FIRING.MANUAL },
);

export type AutomationFiringKind = (typeof AUTOMATION_FIRING)[keyof typeof AUTOMATION_FIRING];

/**
 * Whether a run of each firing hands its agent words someone other than the
 * automation's owner chose, beside the owner's prompt: a GitHub event's
 * title and branch, chosen by whoever caused it; a webhook's body, by its
 * caller; and an integration's event, by whoever caused the error. A
 * schedule's run and a "Run now" carry the owner's prompt alone.
 */
export const FIRING_HANDS_OUTSIDE_WORDS = {
  [AUTOMATION_FIRING.SCHEDULE]: false,
  [AUTOMATION_FIRING.GITHUB]: true,
  [AUTOMATION_FIRING.WEBHOOK]: true,
  [AUTOMATION_FIRING.INTEGRATION]: true,
  [AUTOMATION_FIRING.MANUAL]: false,
} as const satisfies Record<AutomationFiringKind, boolean>;

/** Where a run stands. */
export const AUTOMATION_RUN_STATUS = {
  /** Recorded and not yet acted on. */
  QUEUED: "queued",
  /** Its coding agent was started; how the agent is doing is the agent's own status. */
  STARTED: "started",
  /** A guard held it back; nothing was started. */
  SKIPPED: "skipped",
  /** The service could not start its agent. */
  FAILED: "failed",
} as const;

export type AutomationRunStatus =
  (typeof AUTOMATION_RUN_STATUS)[keyof typeof AUTOMATION_RUN_STATUS];

/** Why a run was skipped or failed, one fixed word each, so nothing a provider said reaches the history. */
export const AUTOMATION_RUN_REASON = {
  /** As many of its agents as the guard allows were still at work. */
  CONCURRENCY: "concurrency",
  /** It had already started as many runs as its daily cap allows. */
  DAILY_CAP: "daily-cap",
  /** The task is gone, or no longer reachable by the account. */
  TASK_UNREACHABLE: "plan-unreachable",
  /** Its creator is no longer a member of its workspace, and a run starts as its creator. */
  CREATOR_LEFT: "creator-left",
  /** No longer produced, but still read: rows written before a run could start in no repository hold it. */
  NO_REPOSITORY: "no-repository",
  /** The GitHub installation connected to the task's workspace no longer reaches the repository. */
  REPOSITORY_UNREACHABLE: "repository-unreachable",
  /** No longer produced, but still read: rows written before repositories came only from the workspace's installation hold it. */
  GITHUB_SIGN_IN: "github-sign-in",
  /** The model or effort named is no longer offered. */
  MODEL: "model",
  /** Its creator connected neither a subscription nor an API key for the model's provider, and our key pays for no coding agent. */
  CREDENTIAL_MISSING: "credential-missing",
  /** The coding agents' service could not be reached. */
  UNAVAILABLE: "unavailable",
  /** The task moved to another repository after this run's GitHub event was queued. */
  REPOSITORY_CHANGED: "repository-changed",
  /** The automation was paused after this run was queued and before it was acted on. */
  PAUSED: "paused",
  /** It waited queued past the hour it could still be started in, the sweep down or failing all that while. */
  MISSED: "missed",
  /** No longer produced, but still read: rows written before a run started a fresh agent in place of a gone one hold it. */
  AGENT_GONE: "agent-gone",
  /** A run on the same subject (one Sentry issue) started within the trigger's cooldown. */
  SAME_SUBJECT: "same-subject",
  /** Not why it did not start: a run that started a fresh agent, the one its runs went to being gone or archived, which runs go to from then on. */
  AGENT_REPLACED: "agent-replaced",
} as const;

export type AutomationRunReason =
  (typeof AUTOMATION_RUN_REASON)[keyof typeof AUTOMATION_RUN_REASON];

export const automationRunStatusSchema = EffectSchema.Literals(
  Object.values(AUTOMATION_RUN_STATUS),
);

export const automationRunReasonSchema = EffectSchema.Literals(
  Object.values(AUTOMATION_RUN_REASON),
);

/** A run's status as an answer reads it; one this build does not know reads as queued, which claims nothing was done yet. */
export const automationRunStatusReadSchema = literalsReadingUnknown(
  Object.values(AUTOMATION_RUN_STATUS),
  AUTOMATION_RUN_STATUS.QUEUED,
);

/** Why a run did not start, as an answer reads it; one this build does not know reads as the agents unreachable, the most general why. */
export const automationRunReasonReadSchema = literalsReadingUnknown(
  Object.values(AUTOMATION_RUN_REASON),
  AUTOMATION_RUN_REASON.UNAVAILABLE,
);

/** The query an automation list may narrow by: one task's automations alone. */
export const AUTOMATION_LIST_QUERY = { TASK_ID: "taskId", WORKSPACE_ID: "workspaceId" } as const;

/**
 * One run as the history shows it: what fired it, where it stands, why
 * where it did not start, and the agent it started with that agent's own
 * status and title as its tab reads them, null where it started none or
 * the agent is gone. Instants are epoch milliseconds.
 */
export const automationRunSummarySchema = EffectSchema.Struct({
  id: wireUuidSchema,
  firing: automationFiringReadSchema,
  status: automationRunStatusReadSchema,
  reason: EffectSchema.NullOr(automationRunReasonReadSchema),
  agent: EffectSchema.NullOr(
    EffectSchema.Struct({
      id: wireUuidSchema,
      title: EffectSchema.NullOr(EffectSchema.String),
      status: agentStatusSchema,
      /** Whether it runs on the reading account's own keys; absent from a service before it. */
      ownKey: EffectSchema.optionalKey(EffectSchema.Boolean),
      /** Why it failed, where it did, as its own end line says; absent otherwise, and from a service before it. */
      failureReason: EffectSchema.optionalKey(agentFailureSchema),
    }),
  ),
  firedAt: countedNumber,
  settledAt: EffectSchema.NullOr(countedNumber),
});

export type AutomationRunSummary = typeof automationRunSummarySchema.Type;

/**
 * One automation as the list shows it: the task it works on, whether it
 * runs and why not where the service paused it, what fires it and what it
 * starts, its guards, when a schedule is next due, and its newest run.
 */
const automationSummarySchema = EffectSchema.Struct({
  id: wireUuidSchema,
  /** The task it was made on; null for an automation made on its workspace with no task, which its repositories stand in for. */
  taskId: EffectSchema.NullOr(wireUuidSchema),
  taskName: EffectSchema.NullOr(EffectSchema.String),
  /** The workspace it belongs to, whose members its scope lets reach it; absent from a service before it. */
  workspaceId: EffectSchema.optionalKey(EffectSchema.String),
  name: EffectSchema.String,
  enabled: EffectSchema.Boolean,
  /**
   * Always null: nothing pauses an automation for its failures. The service
   * still sends it, because a desktop from before reads it as required, and
   * a desktop reads past it.
   */
  pausedReason: EffectSchema.optionalKey(EffectSchema.Null),
  trigger: automationTriggerReadSchema,
  action: automationActionSchema,
  /** The limits it once ran under, which nothing reads; a service still sends them for the builds before it that require them. */
  guards: EffectSchema.optionalKey(automationGuardsSchema),
  nextRunAt: EffectSchema.NullOr(countedNumber),
  lastRun: EffectSchema.NullOr(automationRunSummarySchema),
  createdAt: countedNumber,
  /** When it was last changed, made, edited, turned on or off, or taken over, never by a run; absent from a service before it. */
  updatedAt: EffectSchema.optionalKey(countedNumber),
  /** A scope this build does not know reads as absent, which reads as personal, the narrower. */
  scope: optionalReadingUnknown(automationScopeSchema),
  repositories: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  /**
   * Where a run lands; a same-agent target reads as no agent until its first
   * run, and once its agent is deleted until the next. One of a kind this
   * build does not know reads as absent, which reads as a new agent each run.
   */
  target: optionalReadingUnknown(automationTargetSchema),
  archiveSuccessful: EffectSchema.optionalKey(EffectSchema.Boolean),
  /** Whether each run's result is sent to its owner on Slack by the workspace's bot; absent from a service before it. */
  slackDelivery: EffectSchema.optionalKey(EffectSchema.Boolean),
  /**
   * The suggestion it was made from, which the list then suggests no more;
   * null for one made otherwise, and absent from a service before it. Note
   * that it is read as any text, not this release's presets, so a preset a
   * newer service added, or one since retired, never refuses the list.
   */
  preset: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  /**
   * The machine its runs start on, the cloud or one of its creator's devices
   * by id, as `create_automation` named it; null where none was named, which
   * places a run as a Start naming none is, and absent from a service before
   * it, as is a machine this build does not know.
   */
  runsOn: optionalReadingUnknown(EffectSchema.NullOr(agentRunsOnRequestSchema)),
  /**
   * The address a webhook trigger's caller posts to, as the client that read
   * the automation reaches the service; the service sends none, since the
   * one origin that holds is the caller's.
   */
  webhookUrl: EffectSchema.optionalKey(EffectSchema.String),
  /** Whether the account reading it created it, which a run starts as; absent from a service before it. */
  mine: EffectSchema.optionalKey(EffectSchema.Boolean),
  /** The account that created it, which its creator's page lists it under; absent from a service before it. */
  creatorId: EffectSchema.optionalKey(EffectSchema.String),
});

export type AutomationSummary = typeof automationSummarySchema.Type;

/** The account's automations, newest first (GET). */
export const automationListAnswerSchema = EffectSchema.Struct({
  automations: EffectSchema.Array(automationSummarySchema),
});

/**
 * The id of the transaction a write committed in, as Postgres counts it, in
 * decimal: present where the write changed a row, so the desktop following
 * the automations waits for it to arrive before it confirms the write, as
 * Neon's mutations guide says.
 */
const automationTxidSchema = EffectSchema.String.check(EffectSchema.isPattern(/^[0-9]+$/u));

/**
 * One automation as a write answers it; a webhook trigger's secret rides
 * along only on the answer that made it, the one time it is shown.
 */
export const automationAnswerSchema = EffectSchema.Struct({
  automation: automationSummarySchema,
  webhookSecret: EffectSchema.optionalKey(EffectSchema.String),
  txid: EffectSchema.optionalKey(automationTxidSchema),
});

/** A deleted automation (DELETE), with the transaction its row went in. */
export const automationDeletedAnswerSchema = EffectSchema.Struct({
  txid: EffectSchema.optionalKey(automationTxidSchema),
});

/** The repositories an automation's runs work in, `owner/name` each, the first where a run starts: none for runs that work in no repository, and a handful at most. */
const automationRepositoriesSchema = EffectSchema.Array(githubRepositoryFullNameSchema).check(
  EffectSchema.isMaxLength(AUTOMATION_BOUNDS.MAX_REPOSITORIES),
);

/**
 * An automation to make (POST): where it stands, its name, trigger, and
 * action, and its guards or the defaults. It stands on a task, whose
 * workspace and repository it takes, or on a workspace with the
 * repositories its runs work in, none for runs that work in no repository,
 * which is how an automation is made with no task; a request naming both,
 * or neither, is refused, and so is a GitHub trigger with no repository
 * whose events could fire it. An `id` makes it under the id its maker chose
 * (`chosenIdSchema`).
 */
export const automationCreateRequestSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  taskId: EffectSchema.optionalKey(wireUuidSchema),
  workspaceId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  repositories: EffectSchema.optionalKey(automationRepositoriesSchema),
  name: nameSchema,
  trigger: automationTriggerSchema,
  action: automationActionSchema,
  guards: EffectSchema.optionalKey(automationGuardsSchema),
  scope: EffectSchema.optionalKey(automationScopeSchema),
  target: EffectSchema.optionalKey(automationTargetSchema),
  archiveSuccessful: EffectSchema.optionalKey(EffectSchema.Boolean),
  slackDelivery: EffectSchema.optionalKey(EffectSchema.Boolean),
  /** The suggestion it is made from, as the list's card opened it; set only here, since no change names it. */
  preset: EffectSchema.optionalKey(automationPresetSchema),
});

/**
 * How a webhook trigger's caller is admitted and deduplicated: the secret as
 * the `Authorization: Bearer` value, never in the address; a retry carrying
 * the same `Idempotency-Key` header is the same run. A body larger than the
 * bound is refused, and one that is no UTF-8 text, or holds a NUL, too.
 */
export const AUTOMATION_WEBHOOK = {
  IDEMPOTENCY_HEADER: "idempotency-key",
  MAX_BODY_BYTES: 64 * 1024,
} as const;

/**
 * A change to an automation (PATCH): any of its fields, a field left out
 * standing as it was. `webhookSecretHash` replaces a webhook trigger's
 * secret with one the caller minted, by its SHA-256 in hex, so the caller
 * holds the secret before the one before stops admitting calls and the
 * service never sees it. `takeOver`, sent alone by an owner or an admin,
 * makes an automation whose creator left the workspace the caller's, off
 * until they turn it on; a service before it refuses the key.
 */
export const automationChangeRequestSchema = EffectSchema.Struct({
  takeOver: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  webhookSecretHash: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isPattern(/^[0-9a-f]{64}$/u)),
  ),
  name: EffectSchema.optionalKey(nameSchema),
  repositories: EffectSchema.optionalKey(automationRepositoriesSchema),
  enabled: EffectSchema.optionalKey(EffectSchema.Boolean),
  trigger: EffectSchema.optionalKey(automationTriggerSchema),
  action: EffectSchema.optionalKey(automationActionSchema),
  guards: EffectSchema.optionalKey(automationGuardsSchema),
  scope: EffectSchema.optionalKey(automationScopeSchema),
  target: EffectSchema.optionalKey(automationTargetSchema),
  archiveSuccessful: EffectSchema.optionalKey(EffectSchema.Boolean),
  slackDelivery: EffectSchema.optionalKey(EffectSchema.Boolean),
});

/**
 * A "Run now" (POST), under the client's own key, a UUID, so a retry after a
 * lost answer is the same run and the key can never be the instant a
 * schedule's own run is recorded under.
 */
export const automationRunRequestSchema = EffectSchema.Struct({
  idempotencyKey: wireUuidSchema,
});

/** The run a "Run now" made, as it came out. */
export const automationRunAnswerSchema = EffectSchema.Struct({
  run: automationRunSummarySchema,
  txid: EffectSchema.optionalKey(automationTxidSchema),
});

/** An automation's runs, newest first (GET). */
export const automationRunsAnswerSchema = EffectSchema.Struct({
  runs: EffectSchema.Array(automationRunSummarySchema),
});

/** One run of a workspace's runs: the run as an automation's history shows it, and the automation it is a run of. */
export const automationWorkspaceRunSchema = EffectSchema.Struct({
  ...automationRunSummarySchema.fields,
  automation: EffectSchema.Struct({ id: wireUuidSchema, name: EffectSchema.String }),
});

export type AutomationWorkspaceRun = typeof automationWorkspaceRunSchema.Type;
