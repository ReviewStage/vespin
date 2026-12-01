import { Result } from "effect";
import { FIRING_MARK, type FiringMark } from "./automation-firing-mark.js";
import type { AutomationPreset } from "./automation-presets.js";
import {
  nextScheduledRun,
  readSchedule,
  SCHEDULE_REFUSAL,
  type ScheduleRefusal,
} from "./automation-schedule.js";
import type { AutomationChangeParams, AutomationCreateParams } from "./automation-view.js";
import {
  AUTOMATION_ACTION,
  AUTOMATION_BOUNDS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationAction,
  type AutomationScope,
  type AutomationSummary,
  type AutomationTarget,
  type AutomationTargetKind,
  type AutomationTrigger,
  type AutomationTriggerKind,
  GITHUB_DEFAULT_SENDERS,
  GITHUB_TRIGGER_EVENT,
  type GitHubSender,
  type GitHubTriggerEvent,
  type IntegrationTrigger,
  type IntegrationTriggerFilters,
  PULL_REQUEST_DEFAULT_MOMENTS,
  type PullRequestMoment,
  type ScheduleTrigger,
  scheduleRunsOnce,
} from "./automation-wire.js";
import { dateLabel, dateOfWords, dateWall } from "./date-mention.js";
import { INTEGRATION_PROVIDER } from "./integration-wire.js";
import type { ModelChoice } from "./models-wire.js";
import { formatCount } from "./number-format.js";
import { PRODUCT_NAME } from "./product-name.js";
import {
  SENTRY_TRIGGER_EVENT,
  type SentryTriggerEvent,
  SLACK_TRIGGER_EVENT,
  type SlackTriggerEvent,
  TRIGGER_PROVIDER,
  type TriggerEvent,
  type TriggerProvider,
} from "./trigger-catalog.js";

/**
 * automation-draft-model.ts -- an automation as its editor holds it while it is written: its trigger, a schedule in the picker's terms, a GitHub event, or a webhook, the task, the repository, and the owner, with what stops it saving and the write that saves it.
 *
 * The picker writes a schedule as a kind and a time, every hour, every day,
 * on weekdays, on one day of the week, or once on a date, and keeps a cron
 * it did not write as it was, so opening an automation made elsewhere never rewrites its
 * schedule. A GitHub event is chosen by its kind, any label or branch filter
 * it was given kept as it was, since the editor does not show them; a
 * webhook is its kind alone, its secret the service's; an integration's
 * event is chosen with the filters the editor shows. The repository the
 * editor shows is the first, where a run starts; any others it was given
 * are kept behind it, and with none chosen a run works in no repository,
 * which a GitHub trigger, fired by a repository's events, cannot. A save sends only what changed, so a field the editor does not
 * show, a model or a target, stands as the service holds it. Every word a
 * field's problem says is here, beside the rule it states.
 */

/** How the picker spells a schedule. */
export const SCHEDULE_KIND = {
  HOURLY: "hourly",
  DAILY: "daily",
  WEEKDAYS: "weekdays",
  WEEKLY: "weekly",
  /** One date and time, after which it runs no more. */
  ONCE: "once",
  /** A cron the picker did not write, kept as it was. */
  CUSTOM: "custom",
} as const;

export type ScheduleKind = (typeof SCHEDULE_KIND)[keyof typeof SCHEDULE_KIND];

/** What the editor's Type picker offers: each trigger kind, an integration's by its provider. */
export const TRIGGER_CHOICE = {
  SCHEDULE: AUTOMATION_TRIGGER.SCHEDULE,
  GITHUB: AUTOMATION_TRIGGER.GITHUB,
  WEBHOOK: AUTOMATION_TRIGGER.WEBHOOK,
  SENTRY: TRIGGER_PROVIDER.SENTRY,
  SLACK: TRIGGER_PROVIDER.SLACK,
} as const;

export type TriggerChoice = (typeof TRIGGER_CHOICE)[keyof typeof TRIGGER_CHOICE];

/** The fields a draft's problems are said at. */
export const DRAFT_FIELD = {
  NAME: "name",
  SCHEDULE: "schedule",
  PROMPT: "prompt",
  REPOSITORY: "repository",
  /** An integration trigger's filters. */
  FILTERS: "filters",
} as const;

type DraftField = (typeof DRAFT_FIELD)[keyof typeof DRAFT_FIELD];

/** A schedule as the picker holds it: the kind, the time of day, the day of the week cron numbers, the date a one-time one runs on, and the cron a custom one keeps. */
export interface ScheduleDraft {
  readonly kind: ScheduleKind;
  readonly hour: number;
  readonly minute: number;
  readonly weekday: number;
  /** The day a one-time schedule runs on, `YYYY-MM-DD`; empty until one is picked. */
  readonly date: string;
  readonly cron: string;
}

/** An automation as its editor holds it. */
export interface AutomationDraft {
  readonly name: string;
  readonly schedule: ScheduleDraft;
  readonly timezone: string;
  readonly prompt: string;
  /** What fires it: a schedule, a GitHub event, a call to its webhook, or an integration's event. */
  readonly triggerKind: AutomationTriggerKind;
  /** The GitHub event it fires on, where that is its trigger; a new draft's is a pull request opened or updated. */
  readonly githubEvent: GitHubTriggerEvent;
  /** The label, branch, and tag filters a GitHub trigger was given, its default branch among them, kept as they were. */
  readonly githubFilters: {
    readonly labels?: readonly string[];
    readonly branches?: readonly string[];
    readonly defaultBranch?: boolean;
    readonly tags?: readonly string[];
  };
  /** Whose events, at which moments, and whether drafts, forks, and prereleases fire a GitHub trigger: the row of choices under its sentence. */
  readonly githubSettings: GitHubTriggerSettings;
  /** The integration event it fires on, with its filters, kept as it was given; a new draft's is a Sentry alert. */
  readonly integrationTrigger: IntegrationTrigger;
  /** The repository a run starts in, `owner/name`, or none chosen yet. */
  readonly repository: string | null;
  /** Any other repositories its runs work in, kept behind the first as they were given. */
  readonly alsoRepositories: readonly string[];
  readonly owner: AutomationScope;
  /** Where a run lands: a new agent each time, or the one agent each run goes to. */
  readonly target: AutomationTargetKind;
  /** The agent each run goes to where runs land in the same agent, or none chosen, so its first run starts one. */
  readonly agentId: string | null;
  /** The model and effort a new agent runs on, or none for the account's default as it stands when a run starts. */
  readonly choice: ModelChoice | null;
  /** Whether a run's agent is archived once it finishes without failing. */
  readonly archiveSuccessful: boolean;
  /** Whether each run's result is sent to the automation's owner on Slack. */
  readonly slackDelivery: boolean;
  /** The owner's MCP servers a run's new agent is not handed, by connection name (`notion`, `notion-2`), as the agent box's servers button switches them. */
  readonly disabledServers: readonly string[];
}

/** A GitHub trigger's settings as its editor holds them, each stated where the trigger leaves it to a default. */
export interface GitHubTriggerSettings {
  readonly senders: readonly GitHubSender[];
  readonly moments: readonly PullRequestMoment[];
  readonly drafts: boolean;
  readonly forks: boolean;
  readonly prereleases: boolean;
}

/** A GitHub trigger's settings where it names none: people's events, at every moment, no drafts, no forks, no prereleases. */
const GITHUB_DEFAULT_SETTINGS: GitHubTriggerSettings = {
  senders: GITHUB_DEFAULT_SENDERS,
  moments: PULL_REQUEST_DEFAULT_MOMENTS,
  drafts: false,
  forks: false,
  prereleases: false,
};

/** An integration trigger where none was given: a Sentry alert, unfiltered. */
const NEW_INTEGRATION_TRIGGER: IntegrationTrigger = {
  kind: AUTOMATION_TRIGGER.INTEGRATION,
  provider: TRIGGER_PROVIDER.SENTRY,
  event: SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
};

/** What a draft starts from where nothing is written: nine on weekdays, in the zone the window is in. */
export interface DraftDefaults {
  readonly timezone: string;
  readonly owner: AutomationScope;
}

/** A change to an automation as it is gathered, a field at a time. */
type ChangeDraft = {
  -readonly [Key in keyof AutomationChangeParams["change"]]: AutomationChangeParams["change"][Key];
};

/** What each field says while it stops the draft saving. */
export type DraftProblems = { readonly [Field in DraftField]?: string };

/** A new automation's schedule: nine on weekdays. */
const NEW_SCHEDULE: ScheduleDraft = {
  kind: SCHEDULE_KIND.WEEKDAYS,
  hour: 9,
  minute: 0,
  weekday: 1,
  date: "",
  cron: "0 9 * * 1-5",
};

/** Why a schedule was refused, as its field says it. */
const SCHEDULE_REFUSAL_WORDS = {
  [SCHEDULE_REFUSAL.CRON]: `That isn't a schedule ${PRODUCT_NAME} can read.`,
  [SCHEDULE_REFUSAL.TIMEZONE]: "Pick a time zone.",
  [SCHEDULE_REFUSAL.TOO_FREQUENT]: "It can run at most every 15 minutes.",
  [SCHEDULE_REFUSAL.AT]: "Pick a date.",
  [SCHEDULE_REFUSAL.PAST]: "Pick a time in the future.",
} as const satisfies Record<ScheduleRefusal, string>;

/** A one-time schedule's date and time as it is read: `YYYY-MM-DDTHH:mm`. */
const ONCE_AT = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/u;

/** A whole number a cron field spells, within its bounds, or nothing for any other field. */
function cronNumber(field: string | undefined, most: number): number | undefined {
  if (field === undefined || !/^\d+$/u.test(field)) return undefined;
  const value = Number(field);

  return value <= most ? value : undefined;
}

/** The repositories a draft's runs work in: the one shown first, then the others it kept, the first among them once; none where none is chosen. */
export function draftRepositories(draft: AutomationDraft): readonly string[] {
  if (draft.repository === null) return [];
  const first = draft.repository;

  return [first, ...draft.alsoRepositories.filter((repository) => repository !== first)];
}

/** Whether two model choices are one: the same model, effort, and context window, or both the account's default. */
function sameChoice(one: ModelChoice | null, other: ModelChoice | null): boolean {
  if (one === null || other === null) return one === other;

  return (
    one.model === other.model &&
    one.effort === other.effort &&
    one.contextWindow === other.contextWindow
  );
}

/** The agent a draft's runs land in: the one chosen where runs land in the same agent, and none where a new agent takes each, whatever was chosen before. */
function landingAgent(draft: AutomationDraft): string | null {
  return draft.target === AUTOMATION_TARGET.SAME_AGENT ? draft.agentId : null;
}

/** The action a draft's runs take: its task, on its model where it names one, with the servers it switched off. */
function actionOf(draft: AutomationDraft): AutomationAction {
  return {
    kind: AUTOMATION_ACTION.AGENT,
    prompt: draft.prompt.trim(),
    ...(draft.choice === null ? undefined : { choice: draft.choice }),
    ...(draft.disabledServers.length === 0
      ? undefined
      : { disabledServers: draft.disabledServers }),
  };
}

/** Where a draft's runs land, as the service takes it: a new agent, or the same one, chosen or, with none chosen, the one its first run starts. */
function targetOf(draft: AutomationDraft): AutomationTarget {
  return draft.target === AUTOMATION_TARGET.SAME_AGENT
    ? { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: draft.agentId }
    : { kind: AUTOMATION_TARGET.NEW_AGENT };
}

/** A GitHub trigger's settings, each it leaves out at its default. */
function githubSettingsOf(
  trigger: Extract<AutomationTrigger, { kind: typeof AUTOMATION_TRIGGER.GITHUB }>,
): GitHubTriggerSettings {
  return {
    senders: trigger.senders ?? GITHUB_DEFAULT_SETTINGS.senders,
    moments: trigger.moments ?? GITHUB_DEFAULT_SETTINGS.moments,
    drafts: trigger.drafts ?? GITHUB_DEFAULT_SETTINGS.drafts,
    forks: trigger.forks ?? GITHUB_DEFAULT_SETTINGS.forks,
    prereleases: trigger.prereleases ?? GITHUB_DEFAULT_SETTINGS.prereleases,
  };
}

/** Whether two lists hold the same words, in any order. */
function sameSet(one: readonly string[] = [], other: readonly string[] = []): boolean {
  return one.length === other.length && one.every((each) => other.includes(each));
}

/** Whether two GitHub triggers keep to the same labels, branches, and tags, the default branch among them. */
function sameFilters(
  one: AutomationDraft["githubFilters"],
  other: AutomationDraft["githubFilters"],
) {
  return (
    sameSet(one.labels, other.labels) &&
    sameSet(one.branches, other.branches) &&
    sameSet(one.tags, other.tags) &&
    (one.defaultBranch === true) === (other.defaultBranch === true)
  );
}

/** Whether two GitHub triggers' settings say the same. */
function sameSettings(one: GitHubTriggerSettings, other: GitHubTriggerSettings): boolean {
  return (
    sameSet(one.senders, other.senders) &&
    sameSet(one.moments, other.moments) &&
    one.drafts === other.drafts &&
    one.forks === other.forks &&
    one.prereleases === other.prereleases
  );
}

/** An integration trigger's filters as every provider's fields read them, none where it names none. */
export function integrationFiltersOf(trigger: IntegrationTrigger): IntegrationTriggerFilters {
  return trigger.filters ?? {};
}

/** Whether two integration triggers listen for the same event under the same filters, each filter's values in any order. */
function sameIntegrationTrigger(one: IntegrationTrigger, other: IntegrationTrigger): boolean {
  const ones = integrationFiltersOf(one);
  const others = integrationFiltersOf(other);

  return (
    one.provider === other.provider &&
    one.event === other.event &&
    sameSet(ones.project, others.project) &&
    sameSet(ones.environment, others.environment) &&
    sameSet(ones.level, others.level) &&
    sameSet(ones.channel, others.channel)
  );
}

/** Whether one integration filter's values are within the wire's bounds: so many values, each so long. */
export function filterAdmitted(values: readonly string[] = []): boolean {
  return (
    values.length <= AUTOMATION_BOUNDS.MAX_FILTER_VALUES &&
    values.every((value) => value.length <= AUTOMATION_BOUNDS.MAX_FILTER_VALUE_CHARS)
  );
}

/** Whether an integration trigger's filters are each within the wire's bounds. */
function filtersAdmitted(filters: IntegrationTriggerFilters): boolean {
  return [filters.project, filters.environment, filters.level, filters.channel].every(
    filterAdmitted,
  );
}

/** The trigger a draft writes: its schedule's cron and zone, its GitHub event with the filters it kept, its webhook, or its integration's event. */
export function draftTrigger(draft: AutomationDraft): AutomationTrigger {
  switch (draft.triggerKind) {
    case AUTOMATION_TRIGGER.SCHEDULE:
      return scheduleOf(draft);
    case AUTOMATION_TRIGGER.GITHUB: {
      const { senders, moments, drafts, forks, prereleases } = draft.githubSettings;
      // The moments speak to an update alone, and prereleases to a release, so no other event carries them.
      const updated = draft.githubEvent === GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED;
      const release = draft.githubEvent === GITHUB_TRIGGER_EVENT.RELEASE_PUBLISHED;

      return {
        kind: AUTOMATION_TRIGGER.GITHUB,
        event: draft.githubEvent,
        ...draft.githubFilters,
        senders,
        ...(updated ? { moments } : undefined),
        drafts,
        forks,
        ...(release ? { prereleases } : undefined),
      };
    }

    case AUTOMATION_TRIGGER.WEBHOOK:
      return { kind: AUTOMATION_TRIGGER.WEBHOOK };
    case AUTOMATION_TRIGGER.INTEGRATION:
      return draft.integrationTrigger;
  }
}

/** A trimmed text past its bound, or empty, as its field says it; nothing while it reads. */
function textProblem(text: string, most: number, empty: string, long: string): string | undefined {
  const trimmed = text.trim();

  if (trimmed === "") return empty;

  return trimmed.length > most ? long : undefined;
}

/** The schedule a cron reads as in the picker's terms, a cron it did not write kept as custom. */
export function scheduleDraftOf(cron: string): ScheduleDraft {
  const spelled = cron.trim();
  const custom = { ...NEW_SCHEDULE, kind: SCHEDULE_KIND.CUSTOM, cron: spelled };
  const [minuteField, hourField, dayOfMonth, month, dayOfWeek, ...rest] = spelled.split(/\s+/u);
  const minute = cronNumber(minuteField, 59);

  if (rest.length > 0 || minute === undefined || dayOfMonth !== "*" || month !== "*") return custom;

  if (hourField === "*" && dayOfWeek === "*") {
    return { ...NEW_SCHEDULE, kind: SCHEDULE_KIND.HOURLY, minute, cron: spelled };
  }

  const hour = cronNumber(hourField, 23);

  if (hour === undefined) return custom;
  const at = { ...NEW_SCHEDULE, hour, minute, cron: spelled };

  if (dayOfWeek === "*") return { ...at, kind: SCHEDULE_KIND.DAILY };

  if (dayOfWeek === "1-5") return { ...at, kind: SCHEDULE_KIND.WEEKDAYS };
  const weekday = cronNumber(dayOfWeek, 7);

  return weekday === undefined
    ? custom
    : { ...at, kind: SCHEDULE_KIND.WEEKLY, weekday: weekday % 7 };
}

/** The date and time a one-time schedule draft spells: `YYYY-MM-DDTHH:mm`, read in the draft's zone. */
function atOf(schedule: ScheduleDraft): string {
  const pad = (value: number) => String(value).padStart(2, "0");

  return `${schedule.date}T${pad(schedule.hour)}:${pad(schedule.minute)}`;
}

/** The schedule a draft writes: its date and time where it runs once, its cron otherwise, in its zone. */
export function scheduleOf(draft: AutomationDraft): ScheduleTrigger {
  const { schedule, timezone } = draft;

  return schedule.kind === SCHEDULE_KIND.ONCE
    ? { kind: AUTOMATION_TRIGGER.SCHEDULE, at: atOf(schedule), timezone }
    : { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: cronOf(schedule), timezone };
}

/** What a schedule draft spells, its date and time where it runs once and its cron otherwise: what two drafts compare. */
function scheduleSpelling(schedule: ScheduleDraft): string {
  return schedule.kind === SCHEDULE_KIND.ONCE ? atOf(schedule) : cronOf(schedule);
}

/** The schedule a trigger reads as in the picker's terms: its date and time where it runs once, its cron read as `scheduleDraftOf` reads one otherwise. */
function scheduleDraftOfTrigger(trigger: ScheduleTrigger): ScheduleDraft {
  if (!scheduleRunsOnce(trigger)) return scheduleDraftOf(trigger.cron);
  const spelled = ONCE_AT.exec(trigger.at);

  if (spelled === null) return { ...NEW_SCHEDULE, kind: SCHEDULE_KIND.ONCE };
  const [, date = "", hour, minute] = spelled;

  return {
    ...NEW_SCHEDULE,
    kind: SCHEDULE_KIND.ONCE,
    date,
    hour: Number(hour),
    minute: Number(minute),
  };
}

/**
 * A schedule moved to another kind. One moved to Once with no date yet
 * runs on the day after `now` in the draft's zone, at the time it had, so
 * the picker opens on a time still to come.
 */
export function withScheduleKind(
  draft: AutomationDraft,
  kind: ScheduleKind,
  now: Date,
): ScheduleDraft {
  const { schedule } = draft;

  if (kind !== SCHEDULE_KIND.ONCE || schedule.date !== "") return { ...schedule, kind };
  const tomorrow = dateOfWords("tomorrow", now.getTime(), draft.timezone)?.start ?? "";

  return { ...schedule, kind, date: tomorrow };
}

/** The day a one-time schedule's date field reads typed words as, `YYYY-MM-DD`, counted from `now` in `zone` as a date mention's are ("Nov 27", "next fri"); nothing for words that name no day, or a time or a range, which the field has no room for. */
export function onceDateOf(words: string, now: Date, zone: string): string | undefined {
  const span = dateOfWords(words, now.getTime(), zone);
  const wall = span === undefined ? undefined : dateWall(span, zone);

  return wall?.start.time === undefined && wall?.end === undefined ? wall?.start.day : undefined;
}

/** A one-time schedule's day as its field says it: "Nov 27, 2026"; nothing while none is picked. */
export function onceDateText(date: string): string {
  return date === "" ? "" : dateLabel({ start: date });
}

/** The cron a schedule draft spells; a one-time one spells none, and keeps the cron it had. */
export function cronOf(schedule: ScheduleDraft): string {
  const { minute, hour } = schedule;

  switch (schedule.kind) {
    case SCHEDULE_KIND.HOURLY:
      return `${minute} * * * *`;
    case SCHEDULE_KIND.DAILY:
      return `${minute} ${hour} * * *`;
    case SCHEDULE_KIND.WEEKDAYS:
      return `${minute} ${hour} * * 1-5`;
    case SCHEDULE_KIND.WEEKLY:
      return `${minute} ${hour} * * ${schedule.weekday}`;
    case SCHEDULE_KIND.ONCE:
    case SCHEDULE_KIND.CUSTOM:
      return schedule.cron.trim();
  }
}

/**
 * The draft an automation opens as, or a new one's from the defaults. One
 * fired by an event opens with its schedule fields standing at a new one's,
 * only so a draft has them should its trigger become a schedule.
 */
export function automationDraft(
  automation: AutomationSummary | undefined,
  defaults: DraftDefaults,
): AutomationDraft {
  if (automation === undefined) {
    return {
      name: "",
      schedule: NEW_SCHEDULE,
      timezone: defaults.timezone,
      prompt: "",
      triggerKind: AUTOMATION_TRIGGER.SCHEDULE,
      githubEvent: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
      githubFilters: {},
      githubSettings: GITHUB_DEFAULT_SETTINGS,
      integrationTrigger: NEW_INTEGRATION_TRIGGER,
      repository: null,
      alsoRepositories: [],
      owner: defaults.owner,
      target: AUTOMATION_TARGET.NEW_AGENT,
      agentId: null,
      choice: null,
      archiveSuccessful: true,
      slackDelivery: false,
      disabledServers: [],
    };
  }

  const { trigger } = automation;
  const scheduled = trigger.kind === AUTOMATION_TRIGGER.SCHEDULE;
  const github = trigger.kind === AUTOMATION_TRIGGER.GITHUB;

  return {
    name: automation.name,
    schedule: scheduled ? scheduleDraftOfTrigger(trigger) : NEW_SCHEDULE,
    timezone: scheduled ? trigger.timezone : defaults.timezone,
    prompt: automation.action.prompt,
    triggerKind: trigger.kind,
    githubEvent: github ? trigger.event : GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
    githubFilters: github
      ? {
          ...(trigger.labels === undefined ? undefined : { labels: trigger.labels }),
          ...(trigger.branches === undefined ? undefined : { branches: trigger.branches }),
          ...(trigger.defaultBranch === undefined
            ? undefined
            : { defaultBranch: trigger.defaultBranch }),
          ...(trigger.tags === undefined ? undefined : { tags: trigger.tags }),
        }
      : {},
    githubSettings: github ? githubSettingsOf(trigger) : GITHUB_DEFAULT_SETTINGS,
    integrationTrigger:
      trigger.kind === AUTOMATION_TRIGGER.INTEGRATION ? trigger : NEW_INTEGRATION_TRIGGER,
    repository: automation.repositories?.[0] ?? null,
    alsoRepositories: automation.repositories?.slice(1) ?? [],
    owner: automation.scope ?? AUTOMATION_SCOPE.PERSONAL,
    target: automation.target?.kind ?? AUTOMATION_TARGET.NEW_AGENT,
    agentId:
      automation.target?.kind === AUTOMATION_TARGET.SAME_AGENT ? automation.target.agentId : null,
    choice: automation.action.choice ?? null,
    archiveSuccessful: automation.archiveSuccessful ?? false,
    slackDelivery: automation.slackDelivery ?? false,
    disabledServers: automation.action.disabledServers ?? [],
  };
}

/** Whether the automation a draft opened as needs no repository chosen: one on a task, whose repository is its task's. */
export function repositoryHeld(automation: AutomationSummary | undefined): boolean {
  return automation !== undefined && automation.taskId !== null;
}

/**
 * What stops a draft saving, at the field it is about: a name and a task
 * written, a schedule we read and that fires no more often than its
 * floor, a one-time one's date and time still to come unless it stands as
 * `opened` had it, so a spent one may still be renamed, an integration's filters within their bounds,
 * and a repository chosen for a GitHub
 * trigger, whose events come from it, where none is held (`repositoryHeld`).
 */
export function draftProblems(
  draft: AutomationDraft,
  held: boolean,
  now: Date,
  opened?: AutomationDraft,
): DraftProblems {
  const name = textProblem(
    draft.name,
    AUTOMATION_BOUNDS.MAX_NAME_CHARS,
    "Name the automation.",
    `Keep the name under ${AUTOMATION_BOUNDS.MAX_NAME_CHARS} characters.`,
  );

  const prompt = textProblem(
    draft.prompt,
    AUTOMATION_BOUNDS.MAX_PROMPT_CHARS,
    "Tell the agent what to do.",
    `Keep the prompt under ${formatCount(AUTOMATION_BOUNDS.MAX_PROMPT_CHARS)} characters.`,
  );

  const read = readSchedule(scheduleOf(draft), now);

  // Note that a one-time schedule already spent is no problem where it stands as it opened, because only moving it or turning it on sets it to run.
  const spent =
    Result.isFailure(read) &&
    read.failure === SCHEDULE_REFUSAL.PAST &&
    opened !== undefined &&
    sameScheduleOf(draft, opened);

  const schedule =
    draft.triggerKind === AUTOMATION_TRIGGER.SCHEDULE && Result.isFailure(read) && !spent
      ? SCHEDULE_REFUSAL_WORDS[read.failure]
      : draft.triggerKind === AUTOMATION_TRIGGER.GITHUB
        ? githubSettingsProblem(draft)
        : undefined;

  const integration = draft.triggerKind === AUTOMATION_TRIGGER.INTEGRATION;

  const filters =
    integration && !filtersAdmitted(integrationFiltersOf(draft.integrationTrigger))
      ? `Keep each filter to ${AUTOMATION_BOUNDS.MAX_FILTER_VALUES} values of up to ${AUTOMATION_BOUNDS.MAX_FILTER_VALUE_CHARS} characters.`
      : undefined;

  const repository =
    !held && draft.repository === null && draft.triggerKind === AUTOMATION_TRIGGER.GITHUB
      ? "Choose the repository whose events start it."
      : undefined;

  const problems: { [Field in DraftField]?: string } = {};

  if (name !== undefined) problems[DRAFT_FIELD.NAME] = name;

  if (schedule !== undefined) problems[DRAFT_FIELD.SCHEDULE] = schedule;

  if (prompt !== undefined) problems[DRAFT_FIELD.PROMPT] = prompt;

  if (repository !== undefined) problems[DRAFT_FIELD.REPOSITORY] = repository;

  if (filters !== undefined) problems[DRAFT_FIELD.FILTERS] = filters;

  return problems;
}

/** Whether two drafts' schedules say the same: the same kind of spelling, spelled alike, in one zone. */
function sameScheduleOf(one: AutomationDraft, other: AutomationDraft): boolean {
  return (
    (one.schedule.kind === SCHEDULE_KIND.ONCE) === (other.schedule.kind === SCHEDULE_KIND.ONCE) &&
    scheduleSpelling(one.schedule) === scheduleSpelling(other.schedule) &&
    one.timezone === other.timezone
  );
}

/** What stops a GitHub trigger's settings saving: no one whose events fire it, or an update at no moment. */
function githubSettingsProblem(draft: AutomationDraft): string | undefined {
  const { senders, moments } = draft.githubSettings;

  if (draft.githubEvent !== GITHUB_TRIGGER_EVENT.CHECK_FAILED && senders.length === 0) {
    return "Choose whose events start it.";
  }

  if (draft.githubEvent === GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED && moments.length === 0) {
    return "Choose when it starts.";
  }

  return undefined;
}

/** The next instants a draft's schedule is due after `now`, as many as asked; none for one we cannot read. */
export function draftNextRuns(draft: AutomationDraft, now: Date, count: number): readonly number[] {
  if (draft.triggerKind !== AUTOMATION_TRIGGER.SCHEDULE) return [];
  const schedule = scheduleOf(draft);
  const runs: number[] = [];
  let after = now;

  while (runs.length < count) {
    const next = nextScheduledRun(schedule, after);

    if (next === undefined) break;
    runs.push(next.getTime());
    after = next;
  }

  return runs;
}

/** The write that makes a draft an automation in the workspace named, its runs on a new agent each, as the service starts one, in its repositories or in none. */
export function createRequestOf(
  draft: AutomationDraft,
  workspaceId: string,
): AutomationCreateParams {
  const made = {
    workspaceId,
    name: draft.name.trim(),
    trigger: draftTrigger(draft),
    action: actionOf(draft),
    scope: draft.owner,
    target: targetOf(draft),
    archiveSuccessful: draft.archiveSuccessful,
    slackDelivery: draft.slackDelivery,
  } as const;

  return { ...made, repositories: draftRepositories(draft) };
}

/** Whether two drafts say the same: what a page compares to know whether anything was written into it. */
export function sameDraft(one: AutomationDraft, other: AutomationDraft): boolean {
  return (
    one.name.trim() === other.name.trim() &&
    one.prompt.trim() === other.prompt.trim() &&
    one.triggerKind === other.triggerKind &&
    // A GitHub event and its filters, chosen and left behind for another trigger kind, are no change.
    (one.triggerKind !== AUTOMATION_TRIGGER.GITHUB ||
      (one.githubEvent === other.githubEvent &&
        sameFilters(one.githubFilters, other.githubFilters) &&
        sameSettings(one.githubSettings, other.githubSettings))) &&
    (one.triggerKind !== AUTOMATION_TRIGGER.INTEGRATION ||
      sameIntegrationTrigger(one.integrationTrigger, other.integrationTrigger)) &&
    sameScheduleOf(one, other) &&
    one.repository === other.repository &&
    one.owner === other.owner &&
    one.target === other.target &&
    landingAgent(one) === landingAgent(other) &&
    sameChoice(one.choice, other.choice) &&
    sameSet(one.disabledServers, other.disabledServers) &&
    one.archiveSuccessful === other.archiveSuccessful &&
    one.slackDelivery === other.slackDelivery
  );
}

/**
 * What a draft changes of the automation it opened as, each field only
 * where it moved, or nothing where none did. The task keeps the model the
 * automation runs on, which this editor does not show, and a repository is
 * sent only where the automation is not on a task.
 */
export function changeOf(
  draft: AutomationDraft,
  automation: AutomationSummary,
  defaults: DraftDefaults,
): AutomationChangeParams["change"] | undefined {
  const was = automationDraft(automation, defaults);

  const scheduleMoved =
    draft.triggerKind === AUTOMATION_TRIGGER.SCHEDULE && !sameScheduleOf(draft, was);

  // Note that filters let go of on the way to another event and back are a change, because the editor then shows none.
  const eventMoved =
    draft.triggerKind === AUTOMATION_TRIGGER.GITHUB &&
    (draft.githubEvent !== was.githubEvent ||
      !sameFilters(draft.githubFilters, was.githubFilters) ||
      !sameSettings(draft.githubSettings, was.githubSettings));

  const integrationMoved =
    draft.triggerKind === AUTOMATION_TRIGGER.INTEGRATION &&
    !sameIntegrationTrigger(draft.integrationTrigger, was.integrationTrigger);

  const triggerMoved =
    draft.triggerKind !== was.triggerKind || scheduleMoved || eventMoved || integrationMoved;

  const actionMoved =
    draft.prompt.trim() !== was.prompt ||
    !sameChoice(draft.choice, was.choice) ||
    !sameSet(draft.disabledServers, was.disabledServers);

  const targetMoved = draft.target !== was.target || landingAgent(draft) !== landingAgent(was);
  const repositoryMoved = automation.taskId === null && draft.repository !== was.repository;
  const change: ChangeDraft = {};

  if (draft.name.trim() !== was.name) change.name = draft.name.trim();

  if (triggerMoved) change.trigger = draftTrigger(draft);

  // Note that a change names its servers even where none are off, because a change that names none keeps the saved ones.
  if (actionMoved) change.action = { ...actionOf(draft), disabledServers: draft.disabledServers };

  if (targetMoved) change.target = targetOf(draft);

  if (draft.archiveSuccessful !== was.archiveSuccessful) {
    change.archiveSuccessful = draft.archiveSuccessful;
  }

  if (draft.slackDelivery !== was.slackDelivery) change.slackDelivery = draft.slackDelivery;

  if (repositoryMoved) change.repositories = draftRepositories(draft);

  if (draft.owner !== was.owner) change.scope = draft.owner;

  return Object.keys(change).length === 0 ? undefined : change;
}

/**
 * A draft moved to another GitHub event. The label, branch, and tag filters a
 * trigger was given go with the event they were given for, since the
 * editor does not show them and one event's filter can match nothing of
 * another's: a label filter on a push, whose delivery has no labels, would
 * keep the trigger from ever firing.
 */
export function withGithubEvent(
  draft: AutomationDraft,
  event: GitHubTriggerEvent,
): AutomationDraft {
  if (event === draft.githubEvent) return draft;

  return { ...draft, githubEvent: event, githubFilters: {} };
}

/**
 * A new draft filled in from a preset: its name, trigger, task, where its
 * runs land, and archiving, its zone the member's own. One whose runs need
 * no repository starts with none chosen, and one that needs one keeps the
 * one chosen. One for the workspace is the workspace's only where `shared`
 * says the workspace is, since everything in the account's own workspace is
 * its own; who owns any other stays as it was chosen. A GitHub event keeps
 * to the preset's default branch under the settings a new trigger has.
 */
export function presetDraft(
  draft: AutomationDraft,
  preset: AutomationPreset,
  shared: boolean,
): AutomationDraft {
  const { trigger } = preset;

  const filled: AutomationDraft = {
    ...draft,
    name: preset.name,
    prompt: preset.prompt,
    triggerKind: trigger.kind,
    target: preset.target,
    agentId: null,
    archiveSuccessful: preset.archiveSuccessful,
    ...(preset.inRepository ? undefined : { repository: null, alsoRepositories: [] }),
    ...(preset.forWorkspace && shared ? { owner: AUTOMATION_SCOPE.WORKSPACE } : undefined),
  };

  switch (trigger.kind) {
    case AUTOMATION_TRIGGER.SCHEDULE:
      return { ...filled, schedule: scheduleDraftOf(trigger.cron) };
    case AUTOMATION_TRIGGER.GITHUB:
      return {
        ...filled,
        githubEvent: trigger.event,
        githubFilters: { defaultBranch: trigger.defaultBranch },
      };
    case AUTOMATION_TRIGGER.INTEGRATION:
      return { ...filled, integrationTrigger: trigger };
  }
}

const SENTRY_EVENTS: ReadonlySet<TriggerEvent> = new Set(Object.values(SENTRY_TRIGGER_EVENT));

const SLACK_EVENTS: ReadonlySet<TriggerEvent> = new Set(Object.values(SLACK_TRIGGER_EVENT));

function isSentryEvent(event: TriggerEvent): event is SentryTriggerEvent {
  return SENTRY_EVENTS.has(event);
}

function isSlackEvent(event: TriggerEvent): event is SlackTriggerEvent {
  return SLACK_EVENTS.has(event);
}

/** The filters given with every empty field dropped, since an empty one keeps nothing out; none where no field is left. */
function keptFilters<Filters extends IntegrationTriggerFilters>(
  filters: Filters,
): { readonly filters?: Filters } {
  const kept = Object.fromEntries(
    Object.entries(filters).filter(([, values]) => values !== undefined && values.length > 0),
  );

  // SAFETY: the entries kept are some of the filters' own, each as it was.
  return Object.keys(kept).length === 0 ? {} : { filters: kept as Filters };
}

/**
 * The provider's trigger on the event given, or on the provider's first
 * where it delivers no such event, keeping of the filters given only the
 * fields its provider reads, each one left empty dropped.
 */
function integrationTriggerOf(
  provider: TriggerProvider,
  event: TriggerEvent,
  filters: IntegrationTriggerFilters,
): IntegrationTrigger {
  const kind = AUTOMATION_TRIGGER.INTEGRATION;

  switch (provider) {
    case TRIGGER_PROVIDER.SENTRY: {
      const { project, environment, level } = filters;

      return {
        kind,
        provider,
        event: isSentryEvent(event) ? event : SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
        ...keptFilters({
          ...(project === undefined ? undefined : { project }),
          ...(environment === undefined ? undefined : { environment }),
          ...(level === undefined ? undefined : { level }),
        }),
      };
    }

    case TRIGGER_PROVIDER.SLACK: {
      const { channel } = filters;

      return {
        kind,
        provider,
        event: isSlackEvent(event) ? event : SLACK_TRIGGER_EVENT.MESSAGE_POSTED,
        ...keptFilters(channel === undefined ? {} : { channel }),
      };
    }
  }
}

/** The Type picker's choice a draft stands on: its trigger's kind, or its integration's provider. */
export function draftTriggerChoice(draft: AutomationDraft): TriggerChoice {
  return draft.triggerKind === AUTOMATION_TRIGGER.INTEGRATION
    ? draft.integrationTrigger.provider
    : draft.triggerKind;
}

/**
 * A draft moved to the Type picker's choice. An integration keeps its
 * trigger where the provider is the one it had, so going away and back
 * loses nothing, and starts on the provider's first event, unfiltered,
 * where it was another's.
 */
export function withTriggerChoice(draft: AutomationDraft, choice: TriggerChoice): AutomationDraft {
  switch (choice) {
    case TRIGGER_CHOICE.SENTRY:
    case TRIGGER_CHOICE.SLACK: {
      const had = draft.integrationTrigger;

      const integrationTrigger =
        had.provider === choice ? had : integrationTriggerOf(choice, had.event, {});

      return { ...draft, triggerKind: AUTOMATION_TRIGGER.INTEGRATION, integrationTrigger };
    }

    default:
      return { ...draft, triggerKind: choice };
  }
}

/**
 * A draft moved to another event of its integration. The filters stay,
 * since every event of a provider carries the same fields.
 */
export function withIntegrationEvent(draft: AutomationDraft, event: TriggerEvent): AutomationDraft {
  const trigger = draft.integrationTrigger;

  return {
    ...draft,
    integrationTrigger: integrationTriggerOf(
      trigger.provider,
      event,
      integrationFiltersOf(trigger),
    ),
  };
}

/**
 * A draft whose integration trigger keeps to the filters given, merged over
 * those it had. A field left empty keeps nothing out, so it is dropped
 * rather than written empty, and a trigger with no field left names none.
 */
export function withIntegrationFilters(
  draft: AutomationDraft,
  filters: IntegrationTriggerFilters,
): AutomationDraft {
  const trigger = draft.integrationTrigger;
  const merged = { ...integrationFiltersOf(trigger), ...filters };

  return {
    ...draft,
    integrationTrigger: integrationTriggerOf(trigger.provider, trigger.event, merged),
  };
}

/** The values a filter's field spells, comma-separated, each trimmed, empty ones and repeats left out. */
export function filterValuesOf(text: string): readonly string[] {
  const values = text.split(",").map((value) => value.trim());

  return values.filter((value, at) => value !== "" && values.indexOf(value) === at);
}

/**
 * A draft moved to another repository, or to none. An agent works in its
 * own repository, so a same-agent draft lets go of the agent it had chosen,
 * which the picker then offers again from the new repository's agents,
 * rather than send its runs to an agent working elsewhere.
 */
export function withRepository(draft: AutomationDraft, repository: string | null): AutomationDraft {
  if (repository === draft.repository) return draft;

  return { ...draft, repository, agentId: null };
}

/** The mark an editor's Type choice leads with: the one an automation fired so wears in its list, so the menu and the list say a trigger alike. */
export function triggerChoiceMark(choice: TriggerChoice): FiringMark {
  switch (choice) {
    case TRIGGER_CHOICE.SCHEDULE:
      return { kind: FIRING_MARK.SCHEDULE };
    case TRIGGER_CHOICE.WEBHOOK:
      return { kind: FIRING_MARK.WEBHOOK };
    case TRIGGER_CHOICE.GITHUB:
      return { kind: FIRING_MARK.PROVIDER, provider: INTEGRATION_PROVIDER.GITHUB };
    case TRIGGER_CHOICE.SENTRY:
    case TRIGGER_CHOICE.SLACK:
      return { kind: FIRING_MARK.PROVIDER, provider: choice };
  }
}
