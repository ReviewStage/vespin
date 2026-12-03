import { agentFailureWords } from "./agent-failure-words.js";
import { AGENT_STATUS, type AgentStatus } from "./agent-wire.js";
import { onceInstant, SCHEDULE_PRESET, scheduleNextRuns } from "./automation-schedule.js";
import {
  AUTOMATION_BOUNDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationListGroup,
  type AutomationRunReason,
  type AutomationRunSummary,
  type AutomationScope,
  type AutomationSummary,
  type AutomationTrigger,
  GITHUB_DEFAULT_SENDERS,
  GITHUB_SENDER,
  GITHUB_TRIGGER_EVENT,
  type GitHubSender,
  type GitHubTriggerEvent,
  type IntegrationTriggerFilters,
  PULL_REQUEST_DEFAULT_MOMENTS,
  PULL_REQUEST_MOMENT,
  type PullRequestMoment,
  type ScheduleTrigger,
  scheduleRunsOnce,
} from "./automation-wire.js";
import { readerZone } from "./date-mention.js";
import { GLYPH_STATE, GLYPH_STATE_WORDS, STOPPED_WORDS } from "./glyph-state.js";
import { PRODUCT_NAME } from "./product-name.js";
import { titlesNothing } from "./task-wire.js";
import { clockText } from "./time-format.js";
import { SENTRY_LEVEL, TRIGGER_CATALOG, triggerEventEntry } from "./trigger-catalog.js";
import { andList, orList } from "./words.js";

const WEEKDAY_NAMES = [
  "Sundays",
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
] as const;

const RUN_REASON_WORDS = {
  [AUTOMATION_RUN_REASON.CONCURRENCY]: "Skipped: an earlier run's agent was still at work.",
  [AUTOMATION_RUN_REASON.DAILY_CAP]:
    "Skipped: it had already started as many runs today as it may.",
  [AUTOMATION_RUN_REASON.TASK_UNREACHABLE]:
    "Its task is gone, or no longer in one of your workspaces.",
  [AUTOMATION_RUN_REASON.CREATOR_LEFT]: "Its creator is no longer in the workspace.",
  [AUTOMATION_RUN_REASON.NO_REPOSITORY]: "It names no repository to work in.",
  [AUTOMATION_RUN_REASON.REPOSITORY_UNREACHABLE]: `${PRODUCT_NAME} can no longer reach its repository on GitHub.`,
  [AUTOMATION_RUN_REASON.GITHUB_SIGN_IN]: "Its GitHub sign-in expired.",
  [AUTOMATION_RUN_REASON.MODEL]: "Its model is no longer offered. Choose another.",
  [AUTOMATION_RUN_REASON.CREDENTIAL_MISSING]: "Connect its model's provider in settings to run it.",
  [AUTOMATION_RUN_REASON.UNAVAILABLE]: "Agents could not be reached.",
  [AUTOMATION_RUN_REASON.REPOSITORY_CHANGED]:
    "It no longer works in the repository the event came from.",
  [AUTOMATION_RUN_REASON.PAUSED]: "It was turned off before the run could start.",
  [AUTOMATION_RUN_REASON.MISSED]: "It waited too long to start.",
  [AUTOMATION_RUN_REASON.AGENT_GONE]: "The agent its runs go to is gone or archived.",
  [AUTOMATION_RUN_REASON.SAME_SUBJECT]: "Skipped: already ran for this issue within its cooldown.",
  [AUTOMATION_RUN_REASON.AGENT_REPLACED]:
    "Started a fresh agent: the one its runs went to was gone or archived.",
} as const satisfies Record<AutomationRunReason, string>;

const SLACK_CHANNEL_ID = /^[CG][A-Z0-9]+$/u;

function channelWords(channel: string): string {
  return channel.startsWith("#") || SLACK_CHANNEL_ID.test(channel) ? channel : `#${channel}`;
}

const DEFAULT_BRANCH_WORDS = "the default branch";

const GITHUB_EVENT_WORDS = {
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED]: { what: "a pull request", happens: "is opened" },
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_LABELED]: { what: "a pull request", happens: "is labeled" },
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED]: { what: "a pull request", happens: "is updated" },
  [GITHUB_TRIGGER_EVENT.ISSUE_OPENED]: { what: "an issue", happens: "is opened" },
  [GITHUB_TRIGGER_EVENT.ISSUE_LABELED]: { what: "an issue", happens: "is labeled" },
  [GITHUB_TRIGGER_EVENT.CHECK_FAILED]: { what: "a check", happens: "fails" },
  [GITHUB_TRIGGER_EVENT.PUSH]: { what: "commits", happens: "are pushed" },
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_MERGED]: { what: "a pull request", happens: "is merged" },
  [GITHUB_TRIGGER_EVENT.RELEASE_PUBLISHED]: { what: "a release", happens: "is published" },
} as const satisfies Record<GitHubTriggerEvent, { what: string; happens: string }>;

const GITHUB_SENDER_WORDS = {
  [GITHUB_SENDER.PEOPLE]: "people",
  [GITHUB_SENDER.APP_AGENTS]: `${PRODUCT_NAME}'s agents`,
  [GITHUB_SENDER.OTHER_BOTS]: "other bots",
} as const satisfies Record<GitHubSender, string>;

const PULL_REQUEST_MOMENT_WORDS = {
  [PULL_REQUEST_MOMENT.OPENED]: "opened",
  [PULL_REQUEST_MOMENT.READY]: "marked ready",
  [PULL_REQUEST_MOMENT.PUSHED]: "pushed to",
} as const satisfies Record<PullRequestMoment, string>;

const PULL_REQUEST_EVENTS: ReadonlySet<GitHubTriggerEvent> = new Set([
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_LABELED,
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_MERGED,
]);

const FIRING_WORDS = {
  [AUTOMATION_FIRING.SCHEDULE]: "Scheduled run",
  [AUTOMATION_FIRING.MANUAL]: "Run now",
  [AUTOMATION_FIRING.GITHUB]: "GitHub event",
  [AUTOMATION_FIRING.WEBHOOK]: "Webhook called",
  [AUTOMATION_FIRING.INTEGRATION]: "Integration event",
} as const satisfies Record<AutomationRunSummary["firing"]["kind"], string>;

const AGENT_OWNER = "its owner";

function agentLine(
  agent: NonNullable<AutomationRunSummary["agent"]>,
  keyHolder: string | undefined,
): string {
  const standing = AGENT_STATUS_WORDS[agent.status];
  const holder = agent.ownKey === undefined ? keyHolder : agent.ownKey ? undefined : AGENT_OWNER;

  const why =
    agent.failureReason === undefined ? undefined : agentFailureWords(agent.failureReason, holder);

  return agent.status === AGENT_STATUS.FAILED && why !== undefined
    ? `${standing}: ${why}`
    : standing;
}

export const AGENT_STATUS_WORDS = {
  [AGENT_STATUS.STARTING]: "Starting…",
  [AGENT_STATUS.RUNNING]: GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
  [AGENT_STATUS.COMPLETED]: "Finished",
  [AGENT_STATUS.FAILED]: GLYPH_STATE_WORDS[GLYPH_STATE.FAILED],
  [AGENT_STATUS.CANCELED]: STOPPED_WORDS,
} as const satisfies Record<AgentStatus, string>;

const OWNER_ORDER = [AUTOMATION_SCOPE.WORKSPACE, AUTOMATION_SCOPE.PERSONAL] as const;

export const AUTOMATIONS_ORDER = {
  CREATED: "created",
  UPDATED: "updated",
  NAME: "name",
  LAST_RUN: "last-run",
  NEXT_RUN: "next-run",
} as const;

export type AutomationsOrder = (typeof AUTOMATIONS_ORDER)[keyof typeof AUTOMATIONS_ORDER];

export const DEFAULT_AUTOMATIONS_ORDER: AutomationsOrder = AUTOMATIONS_ORDER.CREATED;

export const AUTOMATIONS_ORDER_WORDS = {
  [AUTOMATIONS_ORDER.CREATED]: "Created",
  [AUTOMATIONS_ORDER.UPDATED]: "Last updated",
  [AUTOMATIONS_ORDER.NAME]: "Name",
  [AUTOMATIONS_ORDER.LAST_RUN]: "Last run",
  [AUTOMATIONS_ORDER.NEXT_RUN]: "Next run",
} as const satisfies Record<AutomationsOrder, string>;

export const AUTOMATION_RUN_STANDING = {
  WORKING: "working",
  FAILED: "failed",
  REST: "rest",
} as const;

export type AutomationRunStanding =
  (typeof AUTOMATION_RUN_STANDING)[keyof typeof AUTOMATION_RUN_STANDING];

export const AUTOMATIONS_TAB = {
  LIST: "list",
  RUNS: "runs",
} as const;

export type AutomationsTab = (typeof AUTOMATIONS_TAB)[keyof typeof AUTOMATIONS_TAB];

export const AUTOMATIONS_TAB_WORDS = {
  [AUTOMATIONS_TAB.LIST]: "Automations",
  [AUTOMATIONS_TAB.RUNS]: "Runs",
} as const satisfies Record<AutomationsTab, string>;

export const AUTOMATIONS_TABS_HEARD = {
  TABS: "Show",
  RUNS_SHOWN: "Runs shown",
} as const;

export const RUNS_SHOWN = {
  ALL: "all",
  RUNNING: "running",
  FAILED: "failed",
} as const;

export type RunsShown = (typeof RUNS_SHOWN)[keyof typeof RUNS_SHOWN];

export const RUNS_SHOWN_WORDS = {
  [RUNS_SHOWN.ALL]: "All",
  [RUNS_SHOWN.RUNNING]: "Running",
  [RUNS_SHOWN.FAILED]: "Failed",
} as const satisfies Record<RunsShown, string>;

export const RUNS_SHOWN_NONE = {
  [RUNS_SHOWN.ALL]: "No runs yet.",
  [RUNS_SHOWN.RUNNING]: "Nothing is running.",
  [RUNS_SHOWN.FAILED]: "No run failed.",
} as const satisfies Record<RunsShown, string>;

const SHOWN_STANDING = {
  [RUNS_SHOWN.ALL]: undefined,
  [RUNS_SHOWN.RUNNING]: AUTOMATION_RUN_STANDING.WORKING,
  [RUNS_SHOWN.FAILED]: AUTOMATION_RUN_STANDING.FAILED,
} as const satisfies Record<RunsShown, AutomationRunStanding | undefined>;

/**
 * A workspace's runs, newest first, `shown` narrows them to. Note that a run
 * is shown running only among the newest page, which the live read keeps
 * fresh, since a run held below it, as one a newer run pushed off the page
 * or an older page read, stands as it was last read, and one that has since
 * finished would otherwise count as running for good.
 */
export function shownRuns<Run extends AutomationRunSummary>(
  runs: readonly Run[],
  shown: RunsShown,
): readonly Run[] {
  const standing = SHOWN_STANDING[shown];

  if (standing === undefined) return runs;

  const among =
    shown === RUNS_SHOWN.RUNNING ? runs.slice(0, AUTOMATION_BOUNDS.WORKSPACE_RUNS_PAGE) : runs;

  return among.filter((run) => automationRunStanding(run) === standing);
}

export const AUTOMATION_NEXT = {
  OFF: "off",
  EVENT: "event",
  UNSCHEDULED: "unscheduled",
  RAN: "ran",
  AT: "at",
} as const;

export type AutomationNext =
  | { readonly kind: typeof AUTOMATION_NEXT.OFF }
  | { readonly kind: typeof AUTOMATION_NEXT.EVENT }
  | { readonly kind: typeof AUTOMATION_NEXT.UNSCHEDULED }
  | { readonly kind: typeof AUTOMATION_NEXT.RAN }
  | { readonly kind: typeof AUTOMATION_NEXT.AT; readonly at: number };

export function automationFoldsWith(
  folds: readonly AutomationListGroup[],
  group: AutomationListGroup,
  folded: boolean,
): readonly AutomationListGroup[] {
  const others = folds.filter((each) => each !== group);

  return folded ? [...others, group] : others;
}

export interface AutomationGroup {
  readonly owner: AutomationScope;
  readonly automations: readonly AutomationSummary[];
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const ONCE_AT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u;

function cronNumber(field: string | undefined): number | undefined {
  return field !== undefined && /^\d+$/u.test(field) ? Number(field) : undefined;
}

function zoneWords(timezone: string): string {
  if (timezone === "UTC" || timezone === "Etc/UTC") return "UTC";

  return (
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longGeneric" })
      .formatToParts(Date.now())
      .find((part) => part.type === "timeZoneName")?.value ?? timezone
  );
}

const TYPED_CLOCK = /^(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?m\.?)?$/iu;

export function parseAutomationClock(
  text: string,
): { readonly hour: number; readonly minute: number } | undefined {
  const typed = TYPED_CLOCK.exec(text.trim());

  if (typed === null) return undefined;
  const [, hourDigits = "", minuteDigits = "0", half] = typed;
  const spoken = Number(hourDigits);
  const minute = Number(minuteDigits);

  if (minute > 59) return undefined;

  if (half === undefined) return spoken > 23 ? undefined : { hour: spoken, minute };

  if (spoken < 1 || spoken > 12) return undefined;

  return { hour: (spoken % 12) + (half.toLowerCase() === "p" ? 12 : 0), minute };
}

function scheduleText(cron: string, timezone: string, reader: string): string {
  const spelled = cron.trim();
  const named = timezone === reader ? undefined : zoneWords(timezone);
  const zone = named === undefined ? "" : ` ${named}`;
  const cronZone = named === undefined ? "" : `, ${named}`;

  if (spelled === SCHEDULE_PRESET.HOURLY) return "Every hour";
  const [minuteField, hourField, dayOfMonth, month, dayOfWeek] = spelled.split(/\s+/u);
  const minute = cronNumber(minuteField);
  const hour = cronNumber(hourField);
  const daily = dayOfMonth === "*" && month === "*";

  if (minute === undefined || hour === undefined || !daily) return `${spelled}${cronZone}`;
  const at = clockText(hour, minute);

  if (dayOfWeek === "*") return `Every day at ${at}${zone}`;

  if (dayOfWeek === "1-5") return `Weekdays at ${at}${zone}`;
  const day = cronNumber(dayOfWeek);
  const name = day === undefined ? undefined : WEEKDAY_NAMES[day % 7];

  return name === undefined ? `${spelled}${cronZone}` : `${name} at ${at}${zone}`;
}

function onceText(at: string, timezone: string, reader: string, now: Date): string {
  const spelled = ONCE_AT.exec(at);
  const [, year, month, day, hour, minute] = spelled?.map(Number) ?? [];
  const monthName = month === undefined ? undefined : MONTH_NAMES[month - 1];

  if (monthName === undefined || hour === undefined || minute === undefined) return `Once · ${at}`;
  const thisYear = year === now.getFullYear() ? "" : `, ${year}`;
  const zone = timezone === reader ? "" : ` ${zoneWords(timezone)}`;

  return `Once · ${monthName} ${day}${thisYear}, ${clockText(hour, minute)}${zone}`;
}

function scheduleTriggerText(trigger: ScheduleTrigger, reader: string): string {
  return scheduleRunsOnce(trigger)
    ? onceText(trigger.at, trigger.timezone, reader, new Date())
    : scheduleText(trigger.cron, trigger.timezone, reader);
}

export function automationOwner(automation: AutomationSummary): AutomationScope {
  return automation.scope ?? AUTOMATION_SCOPE.PERSONAL;
}

export function automationManager<Manager extends { readonly id: string }>(
  automation: Pick<AutomationSummary, "target">,
  managers: readonly Manager[],
): Manager | undefined {
  const target = automation.target;

  if (target?.kind !== AUTOMATION_TARGET.SAME_AGENT || target.agentId === null) return undefined;

  return managers.find((manager) => manager.id === target.agentId);
}

function automationFinished(automation: AutomationSummary): boolean {
  return automationNext(automation).kind === AUTOMATION_NEXT.RAN;
}

function byInstant(a: number | undefined, b: number | undefined, latest: boolean): number {
  if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined);

  return latest ? b - a : a - b;
}

function dueAt(automation: AutomationSummary): number | undefined {
  const next = automationNext(automation);

  return next.kind === AUTOMATION_NEXT.AT ? next.at : undefined;
}

function changedAt(automation: AutomationSummary): number {
  return automation.updatedAt ?? automation.createdAt;
}

function byNewest(a: AutomationSummary, b: AutomationSummary): number {
  return b.createdAt - a.createdAt;
}

function byOrder(order: AutomationsOrder): (a: AutomationSummary, b: AutomationSummary) => number {
  switch (order) {
    case AUTOMATIONS_ORDER.CREATED:
      return byNewest;
    case AUTOMATIONS_ORDER.UPDATED:
      return (a, b) => changedAt(b) - changedAt(a) || byNewest(a, b);
    case AUTOMATIONS_ORDER.NAME:
      return (a, b) => a.name.localeCompare(b.name) || byNewest(a, b);
    case AUTOMATIONS_ORDER.LAST_RUN:
      return (a, b) => byInstant(a.lastRun?.firedAt, b.lastRun?.firedAt, true) || byNewest(a, b);
    case AUTOMATIONS_ORDER.NEXT_RUN:
      return (a, b) => byInstant(dueAt(a), dueAt(b), false) || byNewest(a, b);
  }
}

export function automationGroups(
  automations: readonly AutomationSummary[],
  order: AutomationsOrder = DEFAULT_AUTOMATIONS_ORDER,
): readonly AutomationGroup[] {
  const ordered = automations.toSorted(byOrder(order));

  return OWNER_ORDER.flatMap((owner) => {
    const owned = ordered.filter(
      (automation) => automationOwner(automation) === owner && !automationFinished(automation),
    );

    return owned.length === 0 ? [] : [{ owner, automations: owned }];
  });
}

export function finishedAutomations(
  automations: readonly AutomationSummary[],
): readonly AutomationSummary[] {
  return automations
    .filter(automationFinished)
    .toSorted((a, b) => byInstant(a.lastRun?.firedAt, b.lastRun?.firedAt, true) || byNewest(a, b));
}

export function automationTriggerText(
  trigger: AutomationTrigger,
  repositories: readonly string[] = [],
  reader: string = readerZone(),
): string {
  switch (trigger.kind) {
    case AUTOMATION_TRIGGER.SCHEDULE:
      return scheduleTriggerText(trigger, reader);
    case AUTOMATION_TRIGGER.GITHUB: {
      const words = GITHUB_EVENT_WORDS[trigger.event];
      const named = trigger.senders ?? GITHUB_DEFAULT_SENDERS;
      const senders = Object.values(GITHUB_SENDER).filter((sender) => named.includes(sender));
      const fires = trigger.moments ?? PULL_REQUEST_DEFAULT_MOMENTS;
      const moments = Object.values(PULL_REQUEST_MOMENT).filter((moment) => fires.includes(moment));

      const by =
        trigger.event === GITHUB_TRIGGER_EVENT.CHECK_FAILED
          ? ""
          : senders.length === Object.values(GITHUB_SENDER).length
            ? " by anyone"
            : ` by ${orList(senders.map((sender) => GITHUB_SENDER_WORDS[sender]))}`;

      const happens =
        trigger.event === GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED && moments.length > 0
          ? `is ${orList(moments.map((moment) => PULL_REQUEST_MOMENT_WORDS[moment]))}`
          : words.happens;

      const pullRequest = PULL_REQUEST_EVENTS.has(trigger.event);

      const merged = trigger.event === GITHUB_TRIGGER_EVENT.PULL_REQUEST_MERGED;
      const release = trigger.event === GITHUB_TRIGGER_EVENT.RELEASE_PUBLISHED;

      const included = [
        ...(pullRequest && !merged && trigger.drafts === true ? ["drafts"] : []),
        ...(pullRequest && trigger.forks === true ? ["forks"] : []),
        ...(release && trigger.prereleases === true ? ["prereleases"] : []),
      ];

      const also = included.length === 0 ? "" : `, ${andList(included)} included`;
      const where = repositories.length === 0 ? "" : ` in ${orList(repositories)}`;
      const labels = trigger.labels ?? [];

      const branches = [
        ...(trigger.defaultBranch === true ? [DEFAULT_BRANCH_WORDS] : []),
        ...(trigger.branches ?? []),
      ];

      const tags = trigger.tags ?? [];
      const labeled = labels.length === 0 ? "" : ` labeled ${orList(labels)}`;
      const on = branches.length === 0 ? "" : ` on ${orList(branches)}`;
      const tagged = tags.length === 0 ? "" : ` tagged ${orList(tags)}`;

      return `When ${words.what}${by} ${happens}${where}${labeled}${on}${tagged}${also}`;
    }

    case AUTOMATION_TRIGGER.WEBHOOK:
      return "When its webhook is called";
    case AUTOMATION_TRIGGER.INTEGRATION: {
      const provider = TRIGGER_CATALOG[trigger.provider];
      const filters: IntegrationTriggerFilters = trigger.filters ?? {};
      const picked = filters.level ?? [];
      const levels = Object.values(SENTRY_LEVEL).filter((level) => picked.includes(level));

      const projects = filters.project ?? [];
      const environments = filters.environment ?? [];
      const channels = (filters.channel ?? []).map(channelWords);

      const kept = [
        projects.length === 0 ? undefined : `for ${orList(projects)}`,
        environments.length === 0 ? undefined : `in ${orList(environments)}`,
        levels.length === 0 ? undefined : `at ${orList(levels)} level`,
        channels.length === 0 ? undefined : `in ${orList(channels)}`,
      ].flatMap((part) => (part === undefined ? [] : [`, ${part}`]));

      const words = triggerEventEntry(trigger.provider, trigger.event)?.words ?? "an event comes";

      return `When ${words} in ${provider.name}${kept.join("")}`;
    }
  }
}

export function automationRunStanding(run: AutomationRunSummary | null): AutomationRunStanding {
  if (run === null) return AUTOMATION_RUN_STANDING.REST;

  if (run.status === AUTOMATION_RUN_STATUS.FAILED) return AUTOMATION_RUN_STANDING.FAILED;

  switch (run.agent?.status) {
    case AGENT_STATUS.STARTING:
    case AGENT_STATUS.RUNNING:
      return AUTOMATION_RUN_STANDING.WORKING;
    case AGENT_STATUS.FAILED:
      return AUTOMATION_RUN_STANDING.FAILED;
    default:
      return AUTOMATION_RUN_STANDING.REST;
  }
}

export function automationNext(automation: AutomationSummary): AutomationNext {
  const { trigger, lastRun } = automation;
  const scheduled = trigger.kind === AUTOMATION_TRIGGER.SCHEDULE;

  if (
    !automation.enabled &&
    scheduled &&
    scheduleRunsOnce(trigger) &&
    lastRun?.firing.kind === AUTOMATION_FIRING.SCHEDULE &&
    lastRun.firing.dueAt === onceInstant(trigger)?.getTime()
  ) {
    return { kind: AUTOMATION_NEXT.RAN };
  }

  if (!automation.enabled) return { kind: AUTOMATION_NEXT.OFF };

  if (!scheduled) return { kind: AUTOMATION_NEXT.EVENT };

  if (automation.nextRunAt === null) return { kind: AUTOMATION_NEXT.UNSCHEDULED };

  return { kind: AUTOMATION_NEXT.AT, at: automation.nextRunAt };
}

export function automationNextRuns(
  automation: AutomationSummary,
  now: number,
  count: number,
): readonly number[] {
  const { trigger } = automation;

  if (!automation.enabled || trigger.kind !== AUTOMATION_TRIGGER.SCHEDULE) return [];

  return scheduleNextRuns(trigger, new Date(now), count);
}

export function automationFiringTitle(firing: AutomationRunSummary["firing"]): string {
  if (firing.kind === AUTOMATION_FIRING.INTEGRATION) {
    return firing.subject.title ?? `${TRIGGER_CATALOG[firing.provider].name} event`;
  }

  if (firing.kind === AUTOMATION_FIRING.GITHUB && firing.title !== undefined) return firing.title;

  return FIRING_WORDS[firing.kind];
}

export function automationRunTitle(run: AutomationRunSummary): string {
  const title = run.agent?.title ?? null;

  if (title !== null && !titlesNothing(title)) return title;

  return automationFiringTitle(run.firing);
}

export function automationRanLine(run: AutomationRunSummary): string {
  if (run.agent === null) return automationRunLine(run);
  const title = run.agent.title;

  return title === null || titlesNothing(title) ? "Started an agent" : `Started “${title}”`;
}

export interface AutomationRunPlace {
  readonly run: AutomationRunSummary;
  readonly at: number;
  readonly count: number;
  readonly newer: string | undefined;
  readonly older: string | undefined;
}

export function automationRunPlace(
  runs: readonly AutomationRunSummary[],
  agentId: string,
): AutomationRunPlace | undefined {
  const seen = new Set<string>();

  const steps = runs.filter((run) => {
    if (run.agent === null || seen.has(run.agent.id)) return false;
    seen.add(run.agent.id);

    return true;
  });

  const index = steps.findIndex((run) => run.agent?.id === agentId);
  const run = steps[index];

  if (run === undefined) return undefined;

  return {
    run,
    at: steps.length - index,
    count: steps.length,
    newer: steps[index - 1]?.agent?.id,
    older: steps[index + 1]?.agent?.id,
  };
}

function sentenceOf(words: string): string {
  return /[.…!?]$/u.test(words) ? words : `${words}.`;
}

export function automationRunLine(
  run: AutomationRunSummary,
  keyHolder?: string | undefined,
): string {
  if (run.status === AUTOMATION_RUN_STATUS.STARTED) {
    const standing = run.agent === null ? "Its agent is gone" : agentLine(run.agent, keyHolder);

    return run.reason === null
      ? standing
      : `${sentenceOf(standing)} ${RUN_REASON_WORDS[run.reason]}`;
  }

  if (run.reason !== null) return RUN_REASON_WORDS[run.reason];

  switch (run.status) {
    case AUTOMATION_RUN_STATUS.QUEUED:
      return "Waiting to start";
    case AUTOMATION_RUN_STATUS.FAILED:
      return "Couldn't start";
    case AUTOMATION_RUN_STATUS.SKIPPED:
      return "Skipped";
  }
}
