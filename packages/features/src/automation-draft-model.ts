import { Result } from "effect";
import { FIRING_MARK, type FiringMark } from "./automation-firing-mark.js";
import type { AutomationPreset } from "./automation-presets.js";
import {
  nextScheduledRun,
  ONCE_AT,
  readSchedule,
  SCHEDULE_REFUSAL,
  type ScheduleRefusal,
  scheduleRunsPerDay,
} from "./automation-schedule.js";
import type { AutomationChangeParams, AutomationCreateParams } from "./automation-view.js";
import {
  AUTOMATION_ACTION,
  AUTOMATION_ACTION_UNREAD,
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
import type { AutomationProposal } from "./setup-proposal-wire.js";
import {
  INTEGRATION_TRIGGER_FILTER,
  LINEAR_TRIGGER_EVENT,
  type LinearTriggerEvent,
  SENTRY_TRIGGER_EVENT,
  type SentryTriggerEvent,
  SLACK_TRIGGER_EVENT,
  type SlackTriggerEvent,
  TRIGGER_PROVIDER,
  type TriggerEvent,
  type TriggerProvider,
  triggerEventFilters,
} from "./trigger-catalog.js";

export const SCHEDULE_KIND = {
  HOURLY: "hourly",
  DAILY: "daily",
  WEEKDAYS: "weekdays",
  WEEKLY: "weekly",
  ONCE: "once",
  CUSTOM: "custom",
} as const;

export type ScheduleKind = (typeof SCHEDULE_KIND)[keyof typeof SCHEDULE_KIND];

export const TRIGGER_CHOICE = {
  SCHEDULE: AUTOMATION_TRIGGER.SCHEDULE,
  GITHUB: AUTOMATION_TRIGGER.GITHUB,
  WEBHOOK: AUTOMATION_TRIGGER.WEBHOOK,
  SENTRY: TRIGGER_PROVIDER.SENTRY,
  SLACK: TRIGGER_PROVIDER.SLACK,
  LINEAR: TRIGGER_PROVIDER.LINEAR,
} as const;

export type TriggerChoice = (typeof TRIGGER_CHOICE)[keyof typeof TRIGGER_CHOICE];

export const DRAFT_FIELD = {
  NAME: "name",
  SCHEDULE: "schedule",
  PROMPT: "prompt",
  REPOSITORY: "repository",
  FILTERS: "filters",
} as const;

type DraftField = (typeof DRAFT_FIELD)[keyof typeof DRAFT_FIELD];

export interface ScheduleDraft {
  readonly kind: ScheduleKind;
  readonly hour: number;
  readonly minute: number;
  readonly weekday: number;
  readonly date: string;
  readonly cron: string;
}

export interface AutomationDraft {
  readonly name: string;
  readonly schedule: ScheduleDraft;
  readonly timezone: string;
  readonly prompt: string;
  readonly triggerKind: AutomationTriggerKind;
  readonly githubEvent: GitHubTriggerEvent;
  readonly githubFilters: {
    readonly labels?: readonly string[];
    readonly branches?: readonly string[];
    readonly defaultBranch?: boolean;
    readonly tags?: readonly string[];
  };
  readonly githubSettings: GitHubTriggerSettings;
  readonly integrationTrigger: IntegrationTrigger;
  readonly repository: string | null;
  readonly alsoRepositories: readonly string[];
  readonly owner: AutomationScope;
  readonly target: AutomationTargetKind;
  readonly agentId: string | null;
  readonly choice: ModelChoice | null;
  readonly archiveSuccessful: boolean;
  readonly disabledServers: readonly string[];
  readonly unread: boolean;
}

export interface GitHubTriggerSettings {
  readonly senders: readonly GitHubSender[];
  readonly moments: readonly PullRequestMoment[];
  readonly drafts: boolean;
  readonly forks: boolean;
  readonly prereleases: boolean;
}

const GITHUB_DEFAULT_SETTINGS: GitHubTriggerSettings = {
  senders: GITHUB_DEFAULT_SENDERS,
  moments: PULL_REQUEST_DEFAULT_MOMENTS,
  drafts: false,
  forks: false,
  prereleases: false,
};

const NEW_INTEGRATION_TRIGGER: IntegrationTrigger = {
  kind: AUTOMATION_TRIGGER.INTEGRATION,
  provider: TRIGGER_PROVIDER.SENTRY,
  event: SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
};

export interface DraftDefaults {
  readonly timezone: string;
  readonly owner: AutomationScope;
}

type ChangeDraft = {
  -readonly [Key in keyof AutomationChangeParams["change"]]: AutomationChangeParams["change"][Key];
};

export type DraftProblems = { readonly [Field in DraftField]?: string };

const NEW_SCHEDULE: ScheduleDraft = {
  kind: SCHEDULE_KIND.WEEKDAYS,
  hour: 9,
  minute: 0,
  weekday: 1,
  date: "",
  cron: "0 9 * * 1-5",
};

const SCHEDULE_REFUSAL_WORDS = {
  [SCHEDULE_REFUSAL.CRON]: `That isn't a schedule ${PRODUCT_NAME} can read.`,
  [SCHEDULE_REFUSAL.TIMEZONE]: "Pick a time zone.",
  [SCHEDULE_REFUSAL.AT]: "Pick a date.",
  [SCHEDULE_REFUSAL.PAST]: "Pick a time in the future.",
} as const satisfies Record<ScheduleRefusal, string>;

function cronNumber(field: string | undefined, most: number): number | undefined {
  if (field === undefined || !/^\d+$/u.test(field)) return undefined;
  const value = Number(field);

  return value <= most ? value : undefined;
}

export function draftRepositories(draft: AutomationDraft): readonly string[] {
  if (draft.repository === null) return [];
  const first = draft.repository;

  return [first, ...draft.alsoRepositories.filter((repository) => repository !== first)];
}

function sameChoice(one: ModelChoice | null, other: ModelChoice | null): boolean {
  if (one === null || other === null) return one === other;

  return (
    one.model === other.model &&
    one.effort === other.effort &&
    one.contextWindow === other.contextWindow
  );
}

function landingAgent(draft: AutomationDraft): string | null {
  return draft.target === AUTOMATION_TARGET.SAME_AGENT ? draft.agentId : null;
}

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

function targetOf(draft: AutomationDraft): AutomationTarget {
  return draft.target === AUTOMATION_TARGET.SAME_AGENT
    ? { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: draft.agentId }
    : { kind: AUTOMATION_TARGET.NEW_AGENT };
}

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

function sameSet(one: readonly string[] = [], other: readonly string[] = []): boolean {
  return one.length === other.length && one.every((each) => other.includes(each));
}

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

function sameSettings(one: GitHubTriggerSettings, other: GitHubTriggerSettings): boolean {
  return (
    sameSet(one.senders, other.senders) &&
    sameSet(one.moments, other.moments) &&
    one.drafts === other.drafts &&
    one.forks === other.forks &&
    one.prereleases === other.prereleases
  );
}

export function integrationFiltersOf(trigger: IntegrationTrigger): IntegrationTriggerFilters {
  return trigger.filters ?? {};
}

function sameIntegrationTrigger(one: IntegrationTrigger, other: IntegrationTrigger): boolean {
  const ones = integrationFiltersOf(one);
  const others = integrationFiltersOf(other);

  return (
    one.provider === other.provider &&
    one.event === other.event &&
    Object.values(INTEGRATION_TRIGGER_FILTER).every((field) => sameSet(ones[field], others[field]))
  );
}

export function filterAdmitted(values: readonly string[] = []): boolean {
  return (
    values.length <= AUTOMATION_BOUNDS.MAX_FILTER_VALUES &&
    values.every((value) => value.length <= AUTOMATION_BOUNDS.MAX_FILTER_VALUE_CHARS)
  );
}

function filtersAdmitted(filters: IntegrationTriggerFilters): boolean {
  return Object.values(INTEGRATION_TRIGGER_FILTER).every((field) => filterAdmitted(filters[field]));
}

export function draftTrigger(draft: AutomationDraft): AutomationTrigger {
  switch (draft.triggerKind) {
    case AUTOMATION_TRIGGER.SCHEDULE:
      return scheduleOf(draft);
    case AUTOMATION_TRIGGER.GITHUB: {
      const { senders, moments, drafts, forks, prereleases } = draft.githubSettings;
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
      return appliedTriggerOf(draft.integrationTrigger);
  }
}

function textProblem(text: string, most: number, empty: string, long: string): string | undefined {
  const trimmed = text.trim();

  if (trimmed === "") return empty;

  return trimmed.length > most ? long : undefined;
}

function scheduleDraftOf(cron: string): ScheduleDraft {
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

function atOf(schedule: ScheduleDraft): string {
  const pad = (value: number) => String(value).padStart(2, "0");

  return `${schedule.date}T${pad(schedule.hour)}:${pad(schedule.minute)}`;
}

export function scheduleOf(draft: AutomationDraft): ScheduleTrigger {
  const { schedule, timezone } = draft;

  return schedule.kind === SCHEDULE_KIND.ONCE
    ? { kind: AUTOMATION_TRIGGER.SCHEDULE, at: atOf(schedule), timezone }
    : { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: cronOf(schedule), timezone };
}

function scheduleSpelling(schedule: ScheduleDraft): string {
  return schedule.kind === SCHEDULE_KIND.ONCE ? atOf(schedule) : cronOf(schedule);
}

export function scheduleDraftOfTrigger(trigger: ScheduleTrigger): ScheduleDraft {
  if (!scheduleRunsOnce(trigger)) return scheduleDraftOf(trigger.cron);
  const spelled = ONCE_AT.exec(trigger.at);

  if (spelled === null) return { ...NEW_SCHEDULE, kind: SCHEDULE_KIND.ONCE };
  const [, year, month, day, hour, minute] = spelled;

  return {
    ...NEW_SCHEDULE,
    kind: SCHEDULE_KIND.ONCE,
    date: `${year}-${month}-${day}`,
    hour: Number(hour),
    minute: Number(minute),
  };
}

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

export function onceDateOf(words: string, now: Date, zone: string): string | undefined {
  const span = dateOfWords(words, now.getTime(), zone);
  const wall = span === undefined ? undefined : dateWall(span, zone);

  return wall?.start.time === undefined && wall?.end === undefined ? wall?.start.day : undefined;
}

export function onceDateText(date: string): string {
  return date === "" ? "" : dateLabel({ start: date });
}

function cronOf(schedule: ScheduleDraft): string {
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

export function defaultTargetForTrigger(choice: TriggerChoice): AutomationTargetKind {
  return choice === TRIGGER_CHOICE.SCHEDULE
    ? AUTOMATION_TARGET.SAME_AGENT
    : AUTOMATION_TARGET.NEW_AGENT;
}

type DraftSource = Pick<
  AutomationSummary,
  "name" | "trigger" | "action" | "repositories" | "scope" | "target" | "archiveSuccessful"
>;

export function automationDraft(
  automation: DraftSource | undefined,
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
      disabledServers: [],
      unread: false,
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
    disabledServers: automation.action.disabledServers ?? [],
    unread: automation.action.kind === AUTOMATION_ACTION_UNREAD,
  };
}

export function proposedDraft(
  request: AutomationProposal["request"],
  defaults: DraftDefaults,
): AutomationDraft {
  return automationDraft(
    { ...request, archiveSuccessful: request.archiveSuccessful ?? true },
    defaults,
  );
}

export function repositoryHeld(automation: AutomationSummary | undefined): boolean {
  return automation !== undefined && automation.taskId !== null;
}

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

  const prompt =
    opened?.unread === true
      ? `This automation uses a setting this version cannot read. Update ${PRODUCT_NAME} to change it.`
      : textProblem(
          draft.prompt,
          AUTOMATION_BOUNDS.MAX_PROMPT_CHARS,
          "Tell the agent what to do.",
          `Keep the prompt under ${formatCount(AUTOMATION_BOUNDS.MAX_PROMPT_CHARS)} characters.`,
        );

  const read = readSchedule(scheduleOf(draft), now);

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
    integration && !filtersAdmitted(appliedFiltersOf(draft.integrationTrigger))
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

function sameScheduleOf(one: AutomationDraft, other: AutomationDraft): boolean {
  return (
    (one.schedule.kind === SCHEDULE_KIND.ONCE) === (other.schedule.kind === SCHEDULE_KIND.ONCE) &&
    scheduleSpelling(one.schedule) === scheduleSpelling(other.schedule) &&
    one.timezone === other.timezone
  );
}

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

const DAILY_RUNS_SHOWN_FROM = 2;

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

export function draftDailyRuns(draft: AutomationDraft, now: Date): number | undefined {
  if (draft.triggerKind !== AUTOMATION_TRIGGER.SCHEDULE) return undefined;

  if (draft.schedule.kind === SCHEDULE_KIND.ONCE) return undefined;

  const perDay = scheduleRunsPerDay(
    { cron: cronOf(draft.schedule), timezone: draft.timezone },
    now,
  );

  if (perDay === undefined) return undefined;
  const rounded = Math.round(perDay);

  return rounded >= DAILY_RUNS_SHOWN_FROM ? rounded : undefined;
}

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
  } as const;

  return { ...made, repositories: draftRepositories(draft) };
}

export function proposedCreateRequestOf(
  draft: AutomationDraft,
  workspaceId: string,
  proposed: { readonly subject: string; readonly request: AutomationProposal["request"] },
): AutomationCreateParams {
  const { guards, slackDelivery } = proposed.request;

  return {
    ...createRequestOf(draft, workspaceId),
    ...(guards === undefined ? undefined : { guards }),
    ...(slackDelivery === undefined ? undefined : { slackDelivery }),
    proposal: proposed.subject,
  };
}

export function sameDraft(one: AutomationDraft, other: AutomationDraft): boolean {
  return (
    one.name.trim() === other.name.trim() &&
    one.prompt.trim() === other.prompt.trim() &&
    one.triggerKind === other.triggerKind &&
    (one.triggerKind !== AUTOMATION_TRIGGER.GITHUB ||
      (one.githubEvent === other.githubEvent &&
        sameFilters(one.githubFilters, other.githubFilters) &&
        sameSettings(one.githubSettings, other.githubSettings))) &&
    (one.triggerKind !== AUTOMATION_TRIGGER.INTEGRATION ||
      sameIntegrationTrigger(one.integrationTrigger, other.integrationTrigger)) &&
    (one.triggerKind !== AUTOMATION_TRIGGER.SCHEDULE || sameScheduleOf(one, other)) &&
    one.repository === other.repository &&
    one.owner === other.owner &&
    one.target === other.target &&
    landingAgent(one) === landingAgent(other) &&
    sameChoice(one.choice, other.choice) &&
    sameSet(one.disabledServers, other.disabledServers) &&
    one.archiveSuccessful === other.archiveSuccessful
  );
}

export function changeOf(
  draft: AutomationDraft,
  automation: AutomationSummary,
  defaults: DraftDefaults,
): AutomationChangeParams["change"] | undefined {
  const was = automationDraft(automation, defaults);

  const scheduleMoved =
    draft.triggerKind === AUTOMATION_TRIGGER.SCHEDULE && !sameScheduleOf(draft, was);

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

  if (actionMoved) change.action = { ...actionOf(draft), disabledServers: draft.disabledServers };

  if (targetMoved) change.target = targetOf(draft);

  if (draft.archiveSuccessful !== was.archiveSuccessful) {
    change.archiveSuccessful = draft.archiveSuccessful;
  }

  if (repositoryMoved) change.repositories = draftRepositories(draft);

  if (draft.owner !== was.owner) change.scope = draft.owner;

  return Object.keys(change).length === 0 ? undefined : change;
}

export function withGithubEvent(
  draft: AutomationDraft,
  event: GitHubTriggerEvent,
): AutomationDraft {
  if (event === draft.githubEvent) return draft;

  return { ...draft, githubEvent: event, githubFilters: {} };
}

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

const LINEAR_EVENTS: ReadonlySet<TriggerEvent> = new Set(Object.values(LINEAR_TRIGGER_EVENT));

function isLinearEvent(event: TriggerEvent): event is LinearTriggerEvent {
  return LINEAR_EVENTS.has(event);
}

function keptFilters<Filters extends IntegrationTriggerFilters>(
  filters: Filters,
): { readonly filters?: Filters } {
  const kept = Object.fromEntries(
    Object.entries(filters).filter(([, values]) => values !== undefined && values.length > 0),
  );

  // SAFETY: the entries kept are some of the filters' own, each as it was.
  return Object.keys(kept).length === 0 ? {} : { filters: kept as Filters };
}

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

    case TRIGGER_PROVIDER.LINEAR: {
      const { team, label, status } = filters;

      return {
        kind,
        provider,
        event: isLinearEvent(event) ? event : LINEAR_TRIGGER_EVENT.ISSUE_CREATED,
        ...keptFilters({
          ...(team === undefined ? undefined : { team }),
          ...(label === undefined ? undefined : { label }),
          ...(status === undefined ? undefined : { status }),
        }),
      };
    }
  }
}

export function draftTriggerChoice(draft: AutomationDraft): TriggerChoice {
  return draft.triggerKind === AUTOMATION_TRIGGER.INTEGRATION
    ? draft.integrationTrigger.provider
    : draft.triggerKind;
}

export function withTriggerChoice(
  draft: AutomationDraft,
  choice: TriggerChoice,
  followRunnerDefault = false,
): AutomationDraft {
  const target = followRunnerDefault ? defaultTargetForTrigger(choice) : draft.target;

  switch (choice) {
    case TRIGGER_CHOICE.SENTRY:
    case TRIGGER_CHOICE.SLACK:
    case TRIGGER_CHOICE.LINEAR: {
      const had = draft.integrationTrigger;

      const integrationTrigger =
        had.provider === choice ? had : integrationTriggerOf(choice, had.event, {});

      return { ...draft, triggerKind: AUTOMATION_TRIGGER.INTEGRATION, integrationTrigger, target };
    }

    default:
      return { ...draft, triggerKind: choice, target };
  }
}

function appliedFiltersOf(trigger: IntegrationTrigger): IntegrationTriggerFilters {
  const filters = integrationFiltersOf(trigger);

  return Object.fromEntries(
    triggerEventFilters(trigger.provider, trigger.event).map((field) => [field, filters[field]]),
  );
}

function appliedTriggerOf(trigger: IntegrationTrigger): IntegrationTrigger {
  return integrationTriggerOf(trigger.provider, trigger.event, appliedFiltersOf(trigger));
}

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

export function filterValuesOf(text: string): readonly string[] {
  const values = text.split(",").map((value) => value.trim());

  return values.filter((value, at) => value !== "" && values.indexOf(value) === at);
}

export function withRepository(draft: AutomationDraft, repository: string | null): AutomationDraft {
  if (repository === draft.repository) return draft;

  return { ...draft, repository, agentId: null };
}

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
    case TRIGGER_CHOICE.LINEAR:
      return { kind: FIRING_MARK.PROVIDER, provider: choice };
  }
}
