import {
  SCHEDULE_KIND,
  type ScheduleKind,
  TRIGGER_CHOICE,
  type TriggerChoice,
} from "./automation-draft-model.js";
import { AUTOMATION_CALL_FAILURE, type AutomationCallFailure } from "./automation-view.js";
import {
  AUTOMATION_TARGET,
  type AutomationTargetKind,
  GITHUB_SENDER,
  GITHUB_TRIGGER_EVENT,
  type GitHubSender,
  type GitHubTriggerEvent,
  PULL_REQUEST_MOMENT,
  type PullRequestMoment,
} from "./automation-wire.js";
import { AUTOMATION_SAVE_REFUSAL_WORDS } from "./automation-words.js";
import { formatCount } from "./number-format.js";
import { PRODUCT_NAME } from "./product-name.js";
import {
  LINEAR_TRIGGER_EVENT,
  type LinearTriggerEvent,
  SENTRY_LEVEL,
  SENTRY_TRIGGER_EVENT,
  type SentryLevel,
  type SentryTriggerEvent,
  SLACK_TRIGGER_EVENT,
  type SlackTriggerEvent,
} from "./trigger-catalog.js";
import { IRREVERSIBLE_WORDS } from "./words.js";

interface EditorChoice<Value> {
  readonly value: Value;
  readonly label: string;
  readonly detail?: string;
}

export const SCHEDULE_KINDS: readonly EditorChoice<ScheduleKind>[] = [
  { value: SCHEDULE_KIND.HOURLY, label: "Hourly" },
  { value: SCHEDULE_KIND.DAILY, label: "Daily" },
  { value: SCHEDULE_KIND.WEEKDAYS, label: "Weekdays" },
  { value: SCHEDULE_KIND.WEEKLY, label: "Weekly" },
  { value: SCHEDULE_KIND.ONCE, label: "Once" },
  { value: SCHEDULE_KIND.CUSTOM, label: "Custom" },
];

export const AUTOMATION_TRIGGERS: readonly EditorChoice<TriggerChoice>[] = [
  { value: TRIGGER_CHOICE.SCHEDULE, label: "Schedule" },
  { value: TRIGGER_CHOICE.GITHUB, label: "GitHub" },
  { value: TRIGGER_CHOICE.WEBHOOK, label: "Webhook" },
  { value: TRIGGER_CHOICE.SENTRY, label: "Sentry" },
  { value: TRIGGER_CHOICE.SLACK, label: "Slack" },
  { value: TRIGGER_CHOICE.LINEAR, label: "Linear" },
];

export const LINEAR_EVENTS: readonly EditorChoice<LinearTriggerEvent>[] = [
  { value: LINEAR_TRIGGER_EVENT.ISSUE_CREATED, label: "Issue created" },
  {
    value: LINEAR_TRIGGER_EVENT.ISSUE_ASSIGNED,
    label: "Issue assigned",
    detail: "Someone is newly assigned to an issue.",
  },
  {
    value: LINEAR_TRIGGER_EVENT.ISSUE_LABELED,
    label: "Label added",
    detail: "A label is added to an issue. A label filter matches only the labels just added.",
  },
  {
    value: LINEAR_TRIGGER_EVENT.ISSUE_STATUS_CHANGED,
    label: "Status changed",
    detail: "An issue moves to another status. A status filter matches the status it moved to.",
  },
  {
    value: LINEAR_TRIGGER_EVENT.COMMENT_CREATED,
    label: "Comment added",
    detail: "A person comments on an issue. Comments written by apps start nothing.",
  },
];

export const SLACK_EVENTS: readonly EditorChoice<SlackTriggerEvent>[] = [
  {
    value: SLACK_TRIGGER_EVENT.MESSAGE_POSTED,
    label: "New message",
    detail: `A new message, not a thread reply, in a channel ${PRODUCT_NAME}'s Slack bot is in, posted by a person or an app.`,
  },
];

export const SENTRY_EVENTS: readonly EditorChoice<SentryTriggerEvent>[] = [
  {
    value: SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
    label: "Alert triggered (recommended)",
    detail: `Set the alert rule's action to send a notification to the ${PRODUCT_NAME} integration.`,
  },
  { value: SENTRY_TRIGGER_EVENT.ISSUE_CREATED, label: "New issue" },
];

export const SENTRY_LEVELS: readonly EditorChoice<SentryLevel>[] = [
  { value: SENTRY_LEVEL.DEBUG, label: "Debug" },
  { value: SENTRY_LEVEL.INFO, label: "Info" },
  { value: SENTRY_LEVEL.WARNING, label: "Warning" },
  { value: SENTRY_LEVEL.ERROR, label: "Error" },
  { value: SENTRY_LEVEL.FATAL, label: "Fatal" },
];

export const GITHUB_EVENTS: readonly EditorChoice<GitHubTriggerEvent>[] = [
  { value: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED, label: "Pull request opened or updated" },
  { value: GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED, label: "Pull request opened" },
  { value: GITHUB_TRIGGER_EVENT.PULL_REQUEST_LABELED, label: "Pull request labeled" },
  { value: GITHUB_TRIGGER_EVENT.PULL_REQUEST_MERGED, label: "Pull request merged" },
  { value: GITHUB_TRIGGER_EVENT.ISSUE_OPENED, label: "Issue opened" },
  { value: GITHUB_TRIGGER_EVENT.ISSUE_LABELED, label: "Issue labeled" },
  { value: GITHUB_TRIGGER_EVENT.CHECK_FAILED, label: "Checks failed" },
  { value: GITHUB_TRIGGER_EVENT.PUSH, label: "Commits pushed" },
  { value: GITHUB_TRIGGER_EVENT.RELEASE_PUBLISHED, label: "Release published" },
];

export const GITHUB_SENDERS: readonly EditorChoice<GitHubSender>[] = [
  { value: GITHUB_SENDER.PEOPLE, label: "From people" },
  { value: GITHUB_SENDER.APP_AGENTS, label: `From ${PRODUCT_NAME}'s agents` },
  { value: GITHUB_SENDER.OTHER_BOTS, label: "From other bots" },
];

export const PULL_REQUEST_MOMENTS: readonly EditorChoice<PullRequestMoment>[] = [
  { value: PULL_REQUEST_MOMENT.OPENED, label: "When opened" },
  { value: PULL_REQUEST_MOMENT.READY, label: "When marked ready" },
  { value: PULL_REQUEST_MOMENT.PUSHED, label: "When pushed to" },
];

export const PULL_REQUEST_EVENTS: ReadonlySet<GitHubTriggerEvent> = new Set([
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_LABELED,
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
  GITHUB_TRIGGER_EVENT.PULL_REQUEST_MERGED,
]);

export const GITHUB_SWITCH_WORDS = {
  SKIP_DRAFTS: "Skip drafts",
  INCLUDE_FORKS: "Include forks",
  FORKS_DETAIL: "Its code comes from outside the repository, and the agent can push to it.",
  INCLUDE_PRERELEASES: "Include prereleases",
} as const;

export const AUTOMATION_TARGETS: readonly EditorChoice<AutomationTargetKind>[] = [
  { value: AUTOMATION_TARGET.NEW_AGENT, label: "New agent each run" },
  { value: AUTOMATION_TARGET.SAME_AGENT, label: "Same agent" },
];

export const AUTOMATION_RUNNERS: readonly EditorChoice<AutomationTargetKind>[] = [
  {
    value: AUTOMATION_TARGET.SAME_AGENT,
    label: "Manager",
    detail: "Keeps context across runs; uses its own model.",
  },
  {
    value: AUTOMATION_TARGET.NEW_AGENT,
    label: "New agent",
    detail: "Fresh agent per run; best for independent events.",
  },
];

export function automationPromptPlaceholder(
  target: AutomationTargetKind,
  managerName: string | undefined,
): string {
  if (target === AUTOMATION_TARGET.SAME_AGENT) {
    return managerName === undefined
      ? "Tell the Manager what to do each run"
      : `Tell ${managerName} what to do each run`;
  }

  return "Tell the agent what to do each run";
}

export const AUTOMATION_EDITOR_WORDS = {
  NEW: "New automation",
  EDIT: "Edit automation",
  NAME: "Name",
  NAME_PLACEHOLDER: "Untitled automation",
  OWNER: "Owner",
  PERSONAL_OWNER_DETAIL: "Everyone in the workspace can see, run, and change it.",
  YOU: "You",
  ITS_CREATOR: "Its creator",
  TYPE: "Type",
  EVENT: "Event",
  RUNS: "Runs",
  TIME: "Time",
  DAY: "Day",
  DATE: "Date",
  MINUTES_PAST: "Minutes past the hour",
  CRON: "Cron",
  TIME_ZONE: "Time zone",
  SEARCH_ZONES: "Search time zones",
  NO_ZONES: "No time zones match",
  PROMPT_PLACEHOLDER: "Tell the agent what to do each run",
  REPOSITORY: "Repository",
  NO_REPOSITORY: "None",
  TASK_REPOSITORY: "Its task's repository.",
  RUNS_LAND_IN: "Runs land in",
  RUNNER: "Runner",
  MANAGER: "Manager",
  MANAGER_ROLE: "Manager",
  CHIEF_OF_STAFF_ROLE: "Chief of Staff",
  MANAGERS_SECTION: "Managers",
  OTHER_AGENTS_SECTION: "Other agents",
  CHOOSE_MANAGER: "Choose a manager",
  SEARCH_MANAGERS: "Search managers and agents",
  NO_MANAGERS: "No managers or agents match",
  FIRST_RUN_DETAIL: "Started by its first run. Later runs are sent to it.",
  AGENT_DETAIL: "Each run is sent to it as a message, on its own model.",
  MODEL: "Model",
  EFFORT: "Effort",
  DEFAULT_MODEL: "Your default model.",
  MARK_DONE: "Mark finished runs Done",
  AUTO_ARCHIVE_QUIET_RUNS: "Auto-archive quiet runs",
  AUTO_ARCHIVE_QUIET_RUNS_DETAIL: "Archives finished runs when no ask or pull request is open.",
  SHARING_AND_ADVANCED: "Sharing & advanced",
  ADVANCED: "Advanced",
  SAVE: "Save",
  SAVING: "Saving",
  CREATE: "Create",
  CREATING: "Creating",
} as const;

export function workspaceOwnerDetail(workspaceName: string, changers: string): string {
  return `Everyone in ${workspaceName} can see and run it. ${changers}, owners, and admins can change it.`;
}

export function nextRunWords(when: string, dailyRuns?: number): string {
  const next = `Next: ${when}`;

  return dailyRuns === undefined
    ? next
    : `${next} · Runs about ${formatCount(dailyRuns)} times a day`;
}

export const WEBHOOK_WORDS = {
  ADDRESS: "Webhook URL",
  ADDRESS_DETAIL:
    "POST with the secret as Authorization: Bearer. The body shows in the run's transcript, so keep secrets out of it.",
  SAVE_FIRST: "Save to get its URL and secret.",
  COPY_ADDRESS: "Copy URL",
  SECRET: "Secret",
  SECRET_TITLE: "Webhook secret",
  COPY_SECRET: "Copy secret",
  SECRET_ONCE: "You won't be able to see this again. Copy it into your sender now.",
  DONE: "Done",
  NEW_SECRET: "New secret",
  NEW_SECRET_TITLE: "Make a new secret?",
  NEW_SECRET_BODY: `The secret your sender uses now stops working until you give it the new one, which ${PRODUCT_NAME} shows you once. ${IRREVERSIBLE_WORDS}`,
  NEW_SECRET_VERB: "Make secret",
  NEW_SECRET_RUNNING: "Making",
  CURL_LABEL: "Example request",
  CURL_DETAIL: "Replace <YOUR_SECRET> with the secret you copied.",
  CURL_WHAT: "curl command",
  SECRET_PLACEHOLDER: "<YOUR_SECRET>",
  TEST_LABEL: "Test",
  SEND_TEST: "Send test payload",
  SEND_TEST_TITLE: "Send test payload",
  SEND_TEST_BODY_LABEL: "Payload body",
  SEND_TEST_BODY_HINT: "Sent as the webhook body, up to 64 KB.",
  SEND_TEST_VERB: "Send",
  SEND_TEST_RUNNING: "Sending",
  SEND_TEST_TOO_LARGE: "Payload must be 64 KB or smaller.",
  SEND_TEST_INVALID_CHAR: "Payload cannot include null bytes.",
  REPLAY_LAST: "Replay last payload",
  REPLAY_RUNNING: "Replaying",
  REPLAY_PAYLOAD: "Replay payload",
} as const;

export const SENTRY_WORDS = {
  NOT_INSTALLED: "Sentry isn't installed",
  INSTALL: "Install Sentry",
  ASK_TO_INSTALL: `Its events reach ${PRODUCT_NAME} through the workspace's Sentry, which an owner or admin installs in Settings › Workspace under Connections.`,
  INSTALL_DETAIL: `Its events reach ${PRODUCT_NAME} through the workspace's Sentry, installed on the workspace's Settings page on the web.`,
  WITHHELD: `${PRODUCT_NAME} cannot receive Sentry events here. Choose another trigger.`,
  PROJECTS: "Projects",
  PROJECTS_DETAIL: "Project slugs, comma-separated.",
  ENVIRONMENTS: "Environments",
  ENVIRONMENTS_DETAIL: "Comma-separated.",
  ALL: "All",
  LEVELS: "Levels",
  LEVELS_DETAIL: "None picked for every level.",
} as const;

export const LINEAR_WORDS = {
  NOT_CONNECTED: "Linear isn't connected",
  CONNECT: "Connect Linear",
  NOT_CONNECTED_DETAIL: "A Linear admin installs it from Settings › Workspace.",
  WITHHELD: `${PRODUCT_NAME} cannot receive Linear events here. Choose another trigger.`,
  TEAMS: "Teams",
  TEAMS_DETAIL: "Team keys or names, such as ENG, comma-separated. Leave empty for every team.",
  LABELS: "Labels",
  LABELS_DETAIL: "Label names, comma-separated. Leave empty for any label.",
  STATUSES: "Statuses",
  STATUSES_DETAIL:
    "Status names, such as In Progress, comma-separated. Leave empty for any status.",
} as const;

export const SLACK_WORDS = {
  NOT_CONNECTED: "Slack isn't connected",
  OPEN_SETTINGS: "Open workspace settings",
  CONNECT_DETAIL: "Connect Slack to run on new messages.",
  ASK_TO_CONNECT: "An owner or admin needs to connect Slack to this workspace.",
  NOT_CONNECTED_DETAIL: `Its messages reach ${PRODUCT_NAME} through the workspace's Slack bot, which an owner or admin connects, here or in Settings › Workspace under Connections.`,
  CHANNELS: "Channels",
  CHANNELS_DETAIL:
    "Channel names, comma-separated, such as #feedback. Leave empty for every channel the bot is in.",
  CHANNELS_PICKED_DETAIL: "Leave empty for every channel the bot is in.",
  SELECT_CHANNELS: "Select channels",
  SEARCH_CHANNELS: "Search channels",
  LOADING_CHANNELS: "Loading channels",
  NO_CHANNELS: "No channels match",
  UNLISTED_CHANNEL: "Unlisted channel",
  ALREADY_IN_CHANNEL: "Already in channel",
  PRIVATE_CHANNELS: `Private channel? Run /invite @${PRODUCT_NAME} in Slack.`,
} as const;

export const RUNS_AGENT_WORDS = {
  AGENT: "Agent",
  FIRST_RUN: "Started by its first run",
  NO_LONGER_LISTED: "An agent no longer listed",
} as const;

export const NEW_SECRET_REFUSAL_WORDS = {
  ...AUTOMATION_SAVE_REFUSAL_WORDS,
  [AUTOMATION_CALL_FAILURE.UNANSWERED]: "The secret could not be made. Try again.",
} as const satisfies Record<AutomationCallFailure, string>;

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const HOURLY_MINUTES = [0, 15, 30, 45] as const;

export const AUTOMATION_EDITOR_SECTION = {
  SHARING: "Sharing",
  TRIGGER: "Trigger",
  WHEN: "When",
  WHO_RUNS_IT: "Who runs it",
  PROMPT: "Prompt",
  WHERE_IT_RUNS: "Where it runs",
  DELIVERY_AND_ADVANCED: "Delivery & Advanced",
} as const;

export function hourlyLabel(minute: number): string {
  return `At :${String(minute).padStart(2, "0")}`;
}

export function zoneLabel(zone: string): string {
  return zone.replaceAll("_", " ");
}
