import { agentFailureWords } from "./agent-failure-words.js";
import { AGENT_STATUS, type AgentStatus } from "./agent-wire.js";
import { onceInstant, SCHEDULE_PRESET, scheduleNextRuns } from "./automation-schedule.js";
import {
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

/**
 * automation-list-model.ts -- the Automations list as a window draws it: grouped by who owns each, a finished one-time one set apart, with its trigger in words, where its newest run stands, and when it runs next.
 *
 * Who owns an automation is the one thing the list must never leave in
 * doubt, so the list falls into the workspace's automations, then the
 * account's personal ones, and each row names its owner besides. Inside
 * each, the automations stand in the order the reader chose, by when each
 * was made or last changed, its name, its latest run, or its next, the newest made first
 * until they choose, and a tie falls to the newest made. A schedule
 * is said in words where its cron is one the picker writes, and as its cron
 * otherwise, a one-time one as the date and time it runs on, read off its
 * own spelling, its year named only where it is not this one, with its
 * zone named by its city; a GitHub event as what happens
 * and where, a webhook as its call, and an integration's event with the
 * projects, environments, and levels it keeps to. Nothing here formats a date:
 * when a row's next run falls is handed back as an instant for the window to
 * say on its own clock.
 */

/** The days of the week as cron numbers them, as a schedule says them. */
const WEEKDAY_NAMES = [
  "Sundays",
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
] as const;

/** Why a run did not start, or what a started one did beside its start, as its row's line says it. */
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
  // Note that the cooldown is not named, because a run does not keep the one it was skipped under.
  [AUTOMATION_RUN_REASON.SAME_SUBJECT]: "Skipped: already ran for this issue within its cooldown.",
  [AUTOMATION_RUN_REASON.AGENT_REPLACED]:
    "Started a fresh agent: the one its runs went to was gone or archived.",
} as const satisfies Record<AutomationRunReason, string>;

/** A Slack channel's id as Slack spells one: a public channel's `C`, a private one's `G`, then capitals and digits. */
const SLACK_CHANNEL_ID = /^[CG][A-Z0-9]+$/u;

/** A Slack trigger's channel as its sentence names it: with its `#`, unless it is named by its id. */
function channelWords(channel: string): string {
  return channel.startsWith("#") || SLACK_CHANNEL_ID.test(channel) ? channel : `#${channel}`;
}

/** How a trigger kept to its repository's default branch says it, whatever the branch is called. */
const DEFAULT_BRANCH_WORDS = "the default branch";

/** Each GitHub event as a trigger's sentence says what happens, after "When". */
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

/** Whose events a GitHub trigger hears, as its sentence names them after "by". */
const GITHUB_SENDER_WORDS = {
  [GITHUB_SENDER.PEOPLE]: "people",
  [GITHUB_SENDER.APP_AGENTS]: `${PRODUCT_NAME}'s agents`,
  [GITHUB_SENDER.OTHER_BOTS]: "other bots",
} as const satisfies Record<GitHubSender, string>;

/** Each moment of a pull request's update, as its sentence says it after "is". */
const PULL_REQUEST_MOMENT_WORDS = {
  [PULL_REQUEST_MOMENT.OPENED]: "opened",
  [PULL_REQUEST_MOMENT.READY]: "marked ready",
  [PULL_REQUEST_MOMENT.PUSHED]: "pushed to",
} as const satisfies Record<PullRequestMoment, string>;

/** The events a draft or a fork's pull request may be, which a trigger's drafts and forks settings speak to; a merged pull request is never a draft. */
const PULL_REQUEST_EVENTS: ReadonlySet<GitHubTriggerEvent> = new Set([
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_LABELED,
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_MERGED,
]);

/** What fired a run, as its row's title says it while its agent has no title of its own. */
const FIRING_WORDS = {
  [AUTOMATION_FIRING.SCHEDULE]: "Scheduled run",
  [AUTOMATION_FIRING.MANUAL]: "Run now",
  [AUTOMATION_FIRING.GITHUB]: "GitHub event",
  [AUTOMATION_FIRING.WEBHOOK]: "Webhook called",
  [AUTOMATION_FIRING.INTEGRATION]: "Integration event",
} as const satisfies Record<AutomationRunSummary["firing"]["kind"], string>;

/** Whose key a run's agent ran on, where it is not the reader's, as its line names it. */
const AGENT_OWNER = "its owner";

/** Where a started run's agent stands, and why it failed where it did, in the words its own end line uses. */
function agentLine(
  agent: NonNullable<AutomationRunSummary["agent"]>,
  keyHolder: string | undefined,
): string {
  const standing = AGENT_STATUS_WORDS[agent.status];
  // Note that the agent's own account is whose keys it ran on, a same-agent run's a teammate's agent's,
  // so the service's word for it goes before the guess the caller makes from the automation's maker.
  const holder = agent.ownKey === undefined ? keyHolder : agent.ownKey ? undefined : AGENT_OWNER;

  const why =
    agent.failureReason === undefined ? undefined : agentFailureWords(agent.failureReason, holder);

  return agent.status === AGENT_STATUS.FAILED && why !== undefined
    ? `${standing}: ${why}`
    : standing;
}

/** Where a started run's agent stands, as its row's line says it; the admin pages say an agent's status in these words too. Working, Failed, and Stopped are the agent's glyph's own words (`glyph-state.ts`). */
export const AGENT_STATUS_WORDS = {
  [AGENT_STATUS.STARTING]: "Starting…",
  [AGENT_STATUS.RUNNING]: GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
  [AGENT_STATUS.COMPLETED]: "Finished",
  [AGENT_STATUS.FAILED]: GLYPH_STATE_WORDS[GLYPH_STATE.FAILED],
  [AGENT_STATUS.CANCELED]: STOPPED_WORDS,
} as const satisfies Record<AgentStatus, string>;

/** The order the owners' groups stand in: the workspace's first, as the ones every member shares. */
const OWNER_ORDER = [AUTOMATION_SCOPE.WORKSPACE, AUTOMATION_SCOPE.PERSONAL] as const;

/** How the list orders each owner's automations, and the finished ones under them. */
export const AUTOMATIONS_ORDER = {
  /** The newest made first, as the service lists them. */
  CREATED: "created",
  /** The one changed latest first, one from a service that says no change as made. */
  UPDATED: "updated",
  /** By name, A to Z. */
  NAME: "name",
  /** The one that ran latest first, one that never ran last. */
  LAST_RUN: "last-run",
  /** The one due soonest first, one with no instant due last. */
  NEXT_RUN: "next-run",
} as const;

export type AutomationsOrder = (typeof AUTOMATIONS_ORDER)[keyof typeof AUTOMATIONS_ORDER];

/** The order the list stands in until its reader chooses another: the newest made first. */
export const DEFAULT_AUTOMATIONS_ORDER: AutomationsOrder = AUTOMATIONS_ORDER.CREATED;

/** What each order is called, on View options' Order by. */
export const AUTOMATIONS_ORDER_WORDS = {
  [AUTOMATIONS_ORDER.CREATED]: "Created",
  [AUTOMATIONS_ORDER.UPDATED]: "Last updated",
  [AUTOMATIONS_ORDER.NAME]: "Name",
  [AUTOMATIONS_ORDER.LAST_RUN]: "Last run",
  [AUTOMATIONS_ORDER.NEXT_RUN]: "Next run",
} as const satisfies Record<AutomationsOrder, string>;

/** Where an automation's newest run stands, as its row's glyph wears it. */
export const AUTOMATION_RUN_STANDING = {
  /** Its agent is at work. */
  WORKING: "working",
  /** It could not start, or its agent failed. */
  FAILED: "failed",
  /** Nothing to say: it finished, was skipped as asked, or has not run. */
  REST: "rest",
} as const;

export type AutomationRunStanding =
  (typeof AUTOMATION_RUN_STANDING)[keyof typeof AUTOMATION_RUN_STANDING];

/** The Automations page's two tabs, which the bar at its top moves between: the automations, and every run of them. */
export const AUTOMATIONS_TAB = {
  LIST: "list",
  RUNS: "runs",
} as const;

export type AutomationsTab = (typeof AUTOMATIONS_TAB)[keyof typeof AUTOMATIONS_TAB];

/** What each tab is called, in the bar's order. */
export const AUTOMATIONS_TAB_WORDS = {
  [AUTOMATIONS_TAB.LIST]: "Automations",
  [AUTOMATIONS_TAB.RUNS]: "Runs",
} as const satisfies Record<AutomationsTab, string>;

/** What the tabs' bar, and the narrowing of the runs beside it, are heard as. */
export const AUTOMATIONS_TABS_HEARD = {
  TABS: "Show",
  RUNS_SHOWN: "Runs shown",
} as const;

/** Which of a workspace's runs its Runs list shows: all of them, the ones whose agent still works, or the ones that failed. */
export const RUNS_SHOWN = {
  ALL: "all",
  RUNNING: "running",
  FAILED: "failed",
} as const;

export type RunsShown = (typeof RUNS_SHOWN)[keyof typeof RUNS_SHOWN];

/** What each choice that narrows the runs is called, in the bar's order. */
export const RUNS_SHOWN_WORDS = {
  [RUNS_SHOWN.ALL]: "All",
  [RUNS_SHOWN.RUNNING]: "Running",
  [RUNS_SHOWN.FAILED]: "Failed",
} as const satisfies Record<RunsShown, string>;

/** What the list says where the narrowing leaves no run. */
export const RUNS_SHOWN_NONE = {
  [RUNS_SHOWN.ALL]: "No runs yet.",
  [RUNS_SHOWN.RUNNING]: "Nothing is running.",
  [RUNS_SHOWN.FAILED]: "No run failed.",
} as const satisfies Record<RunsShown, string>;

/** The standing each narrowing keeps; none for All, which keeps every run. */
const SHOWN_STANDING = {
  [RUNS_SHOWN.ALL]: undefined,
  [RUNS_SHOWN.RUNNING]: AUTOMATION_RUN_STANDING.WORKING,
  [RUNS_SHOWN.FAILED]: AUTOMATION_RUN_STANDING.FAILED,
} as const satisfies Record<RunsShown, AutomationRunStanding | undefined>;

/** The runs a narrowing keeps, in the order they came. */
export function shownRuns<Run extends AutomationRunSummary>(
  runs: readonly Run[],
  shown: RunsShown,
): readonly Run[] {
  const standing = SHOWN_STANDING[shown];

  if (standing === undefined) return runs;

  return runs.filter((run) => automationRunStanding(run) === standing);
}

/** When an automation runs next, as its row ends. */
export const AUTOMATION_NEXT = {
  /** It is turned off. */
  OFF: "off",
  /** It fires on an event, a webhook or an integration's, so no instant is ever due. */
  EVENT: "event",
  /** Its schedule has no next run. */
  UNSCHEDULED: "unscheduled",
  /** It ran once, as its one-time schedule asked, and was paused for having run. */
  RAN: "ran",
  /** It is due at an instant. */
  AT: "at",
} as const;

export type AutomationNext =
  | { readonly kind: typeof AUTOMATION_NEXT.OFF }
  | { readonly kind: typeof AUTOMATION_NEXT.EVENT }
  | { readonly kind: typeof AUTOMATION_NEXT.UNSCHEDULED }
  | { readonly kind: typeof AUTOMATION_NEXT.RAN }
  | { readonly kind: typeof AUTOMATION_NEXT.AT; readonly at: number };

/**
 * The list's folded groups with `group` folded or opened as asked, each
 * group named once and every other group as it stood, so a fold asked for
 * before the account's folds were read is laid over them as asked, never as
 * a toggle that the folds read could undo.
 */
export function automationFoldsWith(
  folds: readonly AutomationListGroup[],
  group: AutomationListGroup,
  folded: boolean,
): readonly AutomationListGroup[] {
  const others = folds.filter((each) => each !== group);

  return folded ? [...others, group] : others;
}

/** One owner's automations, in the order the list was asked for. */
export interface AutomationGroup {
  readonly owner: AutomationScope;
  readonly automations: readonly AutomationSummary[];
}

/** The months as a one-time schedule names them, January first. */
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

/** A one-time schedule's date and time as it is read: `YYYY-MM-DDTHH:mm`. */
const ONCE_AT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u;

/** A whole number a cron field spells, or nothing for any other field. */
function cronNumber(field: string | undefined): number | undefined {
  return field !== undefined && /^\d+$/u.test(field) ? Number(field) : undefined;
}

/**
 * The zone a schedule's clock is read in, as the platform names it to a
 * person: "Eastern Time", "United Kingdom Time", "India Standard Time", and
 * UTC as itself, since its generic name is an offset. Note that the generic
 * name holds through summer time, as a schedule's zone does, and is read at
 * the present, since a zone's name has changed over its history.
 */
function zoneWords(timezone: string): string {
  if (timezone === "UTC" || timezone === "Etc/UTC") return "UTC";

  return (
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longGeneric" })
      .formatToParts(Date.now())
      .find((part) => part.type === "timeZoneName")?.value ?? timezone
  );
}

/** A time of day as it is typed: hour, optional minutes, optional AM or PM ("2:00 AM", "2pm", "14:30"). */
const TYPED_CLOCK = /^(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?m\.?)?$/iu;

/**
 * The hour (0 to 23) and minute a typed time of day names, read as the
 * summary says one ("2:00 AM") and as a 24-hour clock writes it ("14:30"),
 * or nothing for words that are no time.
 */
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

/** A schedule in words where the picker could have written it, and its cron otherwise. */
function scheduleText(cron: string, timezone: string, reader: string): string {
  const spelled = cron.trim();
  // Note that a schedule set in the reader's own zone names none, so a zone said is one to mind.
  const named = timezone === reader ? undefined : zoneWords(timezone);
  const zone = named === undefined ? "" : ` ${named}`;
  const cronZone = named === undefined ? "" : `, ${named}`;

  // Note that an hourly schedule names no zone, since an hour starts at the same moment in nearly every zone.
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

/**
 * A one-time schedule in words, "Once · Nov 27, 9:00 AM", its year named
 * where it is not the year `now` falls in, and its zone where it is not the
 * reader's.
 */
function onceText(at: string, timezone: string, reader: string, now: Date): string {
  const spelled = ONCE_AT.exec(at);
  const [, year, month, day, hour, minute] = spelled?.map(Number) ?? [];
  const monthName = month === undefined ? undefined : MONTH_NAMES[month - 1];

  if (monthName === undefined || hour === undefined || minute === undefined) return `Once · ${at}`;
  const thisYear = year === now.getFullYear() ? "" : `, ${year}`;
  const zone = timezone === reader ? "" : ` ${zoneWords(timezone)}`;

  return `Once · ${monthName} ${day}${thisYear}, ${clockText(hour, minute)}${zone}`;
}

/** A schedule in words: once on its date, or on its cron. */
function scheduleTriggerText(trigger: ScheduleTrigger, reader: string): string {
  return scheduleRunsOnce(trigger)
    ? onceText(trigger.at, trigger.timezone, reader, new Date())
    : scheduleText(trigger.cron, trigger.timezone, reader);
}

/** Who owns an automation; one a service before scopes answered is its creator's own. */
export function automationOwner(automation: AutomationSummary): AutomationScope {
  return automation.scope ?? AUTOMATION_SCOPE.PERSONAL;
}

/**
 * The Manager an automation hands every run to, among `managers`, the
 * workspace's, as its row names it: none for one that starts a new agent
 * each run, one whose agent its first run is still to start, or one whose
 * agent is no Manager the workspace lists, a coding agent or one archived.
 */
export function automationManager<Manager extends { readonly id: string }>(
  automation: Pick<AutomationSummary, "target">,
  managers: readonly Manager[],
): Manager | undefined {
  const target = automation.target;

  if (target?.kind !== AUTOMATION_TARGET.SAME_AGENT || target.agentId === null) return undefined;

  return managers.find((manager) => manager.id === target.agentId);
}

/**
 * Whether a one-time automation is finished: it ran, as its schedule asked,
 * and stands paused for it. Note that one whose run set it going again is
 * on, so it is never finished.
 */
function automationFinished(automation: AutomationSummary): boolean {
  return automationNext(automation).kind === AUTOMATION_NEXT.RAN;
}

/** Two instants, the earlier first, or the later where `latest`; none stands after any. */
function byInstant(a: number | undefined, b: number | undefined, latest: boolean): number {
  if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined);

  return latest ? b - a : a - b;
}

/** When an automation is next due, where an instant is: none for one off, fired by events, or with no run left. */
function dueAt(automation: AutomationSummary): number | undefined {
  const next = automationNext(automation);

  return next.kind === AUTOMATION_NEXT.AT ? next.at : undefined;
}

/** When an automation was last changed, or made where its service says no change. */
function changedAt(automation: AutomationSummary): number {
  return automation.updatedAt ?? automation.createdAt;
}

/** Two automations the newest made first. */
function byNewest(a: AutomationSummary, b: AutomationSummary): number {
  return b.createdAt - a.createdAt;
}

/** Two automations in the order chosen; a tie falls to the newest made. */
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

/** The list grouped by owner, the workspace's first, an owner with none left out, and a finished one-time automation in none (`finishedAutomations`); each group in `order`. */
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

/**
 * The one-time automations that ran and stand paused for it, which the list
 * folds away under Finished as their history: the one that ran last first,
 * whatever order the list was asked for, since what they did is the one thing
 * left to read of them, and a tie to the newest made.
 */
export function finishedAutomations(
  automations: readonly AutomationSummary[],
): readonly AutomationSummary[] {
  return automations
    .filter(automationFinished)
    .toSorted((a, b) => byInstant(a.lastRun?.firedAt, b.lastRun?.firedAt, true) || byNewest(a, b));
}

/**
 * The automation a page with none picked opens on, as Mail and Notes open on
 * their newest message or note: the one changed latest among those the list
 * stands under an owner, else the finished one that ran last; none where the
 * list holds none.
 */
export function latestAutomation(
  automations: readonly AutomationSummary[],
): AutomationSummary | undefined {
  const standing = automations
    .filter((automation) => !automationFinished(automation))
    .toSorted(byOrder(AUTOMATIONS_ORDER.UPDATED));

  return standing[0] ?? finishedAutomations(automations)[0];
}

/**
 * A trigger as one sentence, as a row and the editor say what fires it: a
 * schedule in words, a GitHub event with the repositories it is heard in and
 * the labels, branches, and tags it keeps to, the default branch named first, a webhook's call, and an
 * integration's event with the provider it comes from.
 */
export function automationTriggerText(
  trigger: AutomationTrigger,
  repositories: readonly string[] = [],
  /** The reader's own zone, which a schedule set in it does not name. */
  reader: string = readerZone(),
): string {
  switch (trigger.kind) {
    case AUTOMATION_TRIGGER.SCHEDULE:
      return scheduleTriggerText(trigger, reader);
    case AUTOMATION_TRIGGER.GITHUB: {
      const words = GITHUB_EVENT_WORDS[trigger.event];
      // Note that each list is read in its own order and once, because a trigger may name one twice.
      const named = trigger.senders ?? GITHUB_DEFAULT_SENDERS;
      const senders = Object.values(GITHUB_SENDER).filter((sender) => named.includes(sender));
      const fires = trigger.moments ?? PULL_REQUEST_DEFAULT_MOMENTS;
      const moments = Object.values(PULL_REQUEST_MOMENT).filter((moment) => fires.includes(moment));

      // A check names no sender, so its sentence says by whom nothing.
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
      // Levels are said least severe first, whatever order they were picked in.
      const picked = filters.level ?? [];
      const levels = Object.values(SENTRY_LEVEL).filter((level) => picked.includes(level));

      const projects = filters.project ?? [];
      const environments = filters.environment ?? [];
      const channels = (filters.channel ?? []).map(channelWords);

      // Note that each filter is said as words after a comma, never set apart by a dot.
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

/**
 * Where a run stands: working while its agent works, failed where it could
 * not start or its agent failed, and at rest otherwise, a skip included,
 * since a skip is the automation doing as it was asked.
 */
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

/**
 * When an automation runs next: off before any instant, since it fires at
 * all, ran where a one-time schedule paused it once its run came, and an
 * event's trigger has none to name.
 */
export function automationNext(automation: AutomationSummary): AutomationNext {
  const { trigger, lastRun } = automation;
  const scheduled = trigger.kind === AUTOMATION_TRIGGER.SCHEDULE;

  // Note that the newest run must be the one its date and time fired, so a run of a schedule it had before is no run of this one.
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

/** The next instants a turned-on scheduled automation is due after `now`, as many as asked, as its page lists them; none for one off or fired by an event. */
export function automationNextRuns(
  automation: AutomationSummary,
  now: number,
  count: number,
): readonly number[] {
  const { trigger } = automation;

  if (!automation.enabled || trigger.kind !== AUTOMATION_TRIGGER.SCHEDULE) return [];

  return scheduleNextRuns(trigger, new Date(now), count);
}

/** What fired a run, in words: what an event is about where it names it, else the kind of firing. */
export function automationFiringTitle(firing: AutomationRunSummary["firing"]): string {
  // An integration's run is titled by what it is about, as a GitHub event's agent is by its issue.
  if (firing.kind === AUTOMATION_FIRING.INTEGRATION) {
    return firing.subject.title ?? `${TRIGGER_CATALOG[firing.provider].name} event`;
  }

  if (firing.kind === AUTOMATION_FIRING.GITHUB && firing.title !== undefined) return firing.title;

  return FIRING_WORDS[firing.kind];
}

/** A run's title: its agent's own, where it has one, else what fired it. */
export function automationRunTitle(run: AutomationRunSummary): string {
  // Note that a placeholder title ("<untitled>") names nothing, so the run is titled as one whose agent has no title.
  const title = run.agent?.title ?? null;

  if (title !== null && !titlesNothing(title)) return title;

  return automationFiringTitle(run.firing);
}

/**
 * What a finished one-time automation's run did, as its row in Finished says
 * it, so the list keeps what each was used for: the agent it started, by its
 * title, or that it started one with none yet; and why it did not start,
 * where it did not.
 */
export function automationRanLine(run: AutomationRunSummary): string {
  if (run.agent === null) return automationRunLine(run);
  const title = run.agent.title;

  return title === null || titlesNothing(title) ? "Started an agent" : `Started “${title}”`;
}

/** Where one agent's run stands among its automation's runs that started an agent: that run, its place counted from the oldest, and the agents of the runs either side. */
export interface AutomationRunPlace {
  readonly run: AutomationRunSummary;
  /** Its place, the oldest being 1. */
  readonly at: number;
  readonly count: number;
  /** The agent of the next newer run, none for the newest. */
  readonly newer: string | undefined;
  /** The agent of the next older run, none for the oldest. */
  readonly older: string | undefined;
}

/**
 * Where an agent's run stands among its automation's runs, newest first as
 * they are read, counting only the runs that started an agent, and each
 * agent once, at its newest run, since an automation that hands every run to
 * one agent opens that same agent from each; none where no run read started it.
 */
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

/** Words closed as a sentence, so another can follow them: a period where they end on none. */
function sentenceOf(words: string): string {
  return /[.…!?]$/u.test(words) ? words : `${words}.`;
}

/** A run's line: why it did not start, where it did not, else where its agent stands and what its start noted, or that it waits to start. */
export function automationRunLine(
  run: AutomationRunSummary,
  /** Whose key the run's agent ran on where it is not the reader's: its creator, whose Settings the reader cannot mend. */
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
