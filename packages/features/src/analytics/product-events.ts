import {
  isRecord,
  isWireArray,
  isWireNumber,
  isWireString,
  type UnparsedWireValue,
} from "@repo/wire";
import {
  APP_PANEL_TAB,
  APP_SETTING_ID,
  type AppPanelTab,
  type AppSettingId,
} from "@repo/wire/app-settings";
import { Option, Schema } from "effect";
import { readHostVersion } from "../host-wire.js";
import type { MentionOfferKind } from "../mention-offer.js";
import {
  MIRROR_FAILURE,
  MIRROR_STEP,
  type MirrorFailure,
  type MirrorStep,
} from "../mirror-steps.js";
import {
  CREDENTIAL_SAVE_KIND,
  type CredentialSaveKind,
  KEY_REJECTION_STAGE,
  type KeyRejectionStage,
  PASTED_KEY_REJECTION,
  type PastedKeyRejection,
  PROVIDER_KEY_PROVIDER,
  type ProviderKeyProvider,
} from "../provider-key-wire.js";
import { SYNC_SWITCHES, type SyncSwitch } from "../sync-families.js";

export const PRODUCT_EVENT = {
  APP_LAUNCH: "app:launch",
  APP_DAY_ACTIVE: "app:day_active",
  ACCOUNT_SIGN_IN: "account:sign_in",
  ACCOUNT_ACTION: "account:action",
  PANEL_TAB_CHANGE: "panel:tab_change",
  SETTINGS_VIEW_OPEN: "settings:view_open",
  SETTINGS_RESET: "settings:reset",
  SEARCH_OPEN: "search:open",
  SURFACE_OPEN: "surface:open",
  UPDATE_ACTION: "update:action",
  UPDATE_FAIL: "update:fail",
  FEEDBACK_SEND: "feedback:send",
  VOICE_PERMISSION: "voice:permission",
  SETTING_UPDATE: "setting:update",
  EXPERIMENT_TOGGLE: "experiment:toggle",
  MIRROR_FAIL: "mirror:fail",
  MIRROR_READY: "mirror:ready",
  APP_READY: "app:ready",
  APP_NOT_READY: "app:not_ready",
  ROWS_DROPPED: "rows:dropped",
  REPLY_DRAWN: "reply:drawn",
  OPEN_DRAWN: "open:drawn",
  TAB_DRAWN: "tab:drawn",
  RESUME_LOAD: "resume:load",
  LAUNCH_LOAD: "launch:load",
  PAGE_SHOWN: "page:shown",
  PICTURE_SHOWN: "picture:shown",
  STANDING_DRAWN: "standing:drawn",
  ATTACHMENT_TOO_LARGE: "attachment:too_large",
  PULL_REQUEST_DRAWN: "pull_request:drawn",
  TAP_LAG: "tap:lag",
  KEY_LAG: "key:lag",
  MENU_SHOWN: "menu:shown",
  KEPT_OPEN: "kept:open",
  KEPT_SIZE: "kept:size",
  SETUP_STEP: "setup:step",
  COMMAND_PALETTE_PICK: "command_palette:pick",
  MENTION_PICKER_PICK: "mention_picker:pick",
  PROVIDER_KEY_CLIENT_REJECT: "provider_key:client_reject",
  TIP_STEP: "tip:step",
  CALL_SHARE_START: "call:share_start",
  CALL_SHARE_STOP: "call:share_stop",
} as const;

export type ProductEventName = (typeof PRODUCT_EVENT)[keyof typeof PRODUCT_EVENT];

export const ProductEventNameSchema = Schema.Literals(Object.values(PRODUCT_EVENT));

export const PRODUCT_SURFACE_EVENT = {
  PANEL_TAB_CHANGE: PRODUCT_EVENT.PANEL_TAB_CHANGE,
  SETTINGS_VIEW_OPEN: PRODUCT_EVENT.SETTINGS_VIEW_OPEN,
  SEARCH_OPEN: PRODUCT_EVENT.SEARCH_OPEN,
  SURFACE_OPEN: PRODUCT_EVENT.SURFACE_OPEN,
  APP_READY: PRODUCT_EVENT.APP_READY,
  APP_NOT_READY: PRODUCT_EVENT.APP_NOT_READY,
  REPLY_DRAWN: PRODUCT_EVENT.REPLY_DRAWN,
  OPEN_DRAWN: PRODUCT_EVENT.OPEN_DRAWN,
  TAB_DRAWN: PRODUCT_EVENT.TAB_DRAWN,
  RESUME_LOAD: PRODUCT_EVENT.RESUME_LOAD,
  LAUNCH_LOAD: PRODUCT_EVENT.LAUNCH_LOAD,
  PAGE_SHOWN: PRODUCT_EVENT.PAGE_SHOWN,
  PICTURE_SHOWN: PRODUCT_EVENT.PICTURE_SHOWN,
  STANDING_DRAWN: PRODUCT_EVENT.STANDING_DRAWN,
  ATTACHMENT_TOO_LARGE: PRODUCT_EVENT.ATTACHMENT_TOO_LARGE,
  PULL_REQUEST_DRAWN: PRODUCT_EVENT.PULL_REQUEST_DRAWN,
  TAP_LAG: PRODUCT_EVENT.TAP_LAG,
  KEY_LAG: PRODUCT_EVENT.KEY_LAG,
  MENU_SHOWN: PRODUCT_EVENT.MENU_SHOWN,
  KEPT_OPEN: PRODUCT_EVENT.KEPT_OPEN,
  SETUP_STEP: PRODUCT_EVENT.SETUP_STEP,
  COMMAND_PALETTE_PICK: PRODUCT_EVENT.COMMAND_PALETTE_PICK,
  MENTION_PICKER_PICK: PRODUCT_EVENT.MENTION_PICKER_PICK,
  PROVIDER_KEY_CLIENT_REJECT: PRODUCT_EVENT.PROVIDER_KEY_CLIENT_REJECT,
  TIP_STEP: PRODUCT_EVENT.TIP_STEP,
  CALL_SHARE_START: PRODUCT_EVENT.CALL_SHARE_START,
  CALL_SHARE_STOP: PRODUCT_EVENT.CALL_SHARE_STOP,
} as const;

export type ProductSurfaceEventName =
  (typeof PRODUCT_SURFACE_EVENT)[keyof typeof PRODUCT_SURFACE_EVENT];

const PRODUCT_SURFACE_EVENT_NAMES: ReadonlySet<string> = new Set(
  Object.values(PRODUCT_SURFACE_EVENT),
);

export function isProductSurfaceEventName(
  value: UnparsedWireValue,
): value is ProductSurfaceEventName {
  return isWireString(value) && PRODUCT_SURFACE_EVENT_NAMES.has(value);
}

export const PRODUCT_EVENT_PROPERTY = {
  APP_VERSION: "app_version",
  IMAGE_COUNT: "image_count",
  ACCOUNT_ACTION: "account_action",
  UPDATE_ACTION: "update_action",
  UPDATE_FAILURE: "update_failure",
  PANEL_TAB: "panel_tab",
  SETTINGS_VIEW: "settings_view",
  SEARCH_SURFACE: "search_surface",
  SURFACE: "surface",
  LAYOUT: "layout",
  PERMISSION_RESULT: "permission_result",
  SETTING_ID: "setting_id",
  SETTING_VALUE: "setting_value",
  EXPERIMENT: "experiment",
  EXPERIMENT_SCOPE: "experiment_scope",
  MIRROR_STEP: "mirror_step",
  MIRROR_FAILURE: "mirror_failure",
  ATTEMPT: "attempt",
  ELAPSED_SECONDS: "elapsed_seconds",
  LAUNCH_SECONDS: "launch_seconds",
  DRAWN_MS: "drawn_ms",
  REPLY_KIND: "reply_kind",
  STANDING_FIELD: "standing_field",
  STANDING_SECONDS: "standing_seconds",
  PROCESS_SECONDS: "process_seconds",
  EVALUATED_SECONDS: "evaluated_seconds",
  NATIVE_SECONDS: "native_seconds",
  COMMITTED_SECONDS: "committed_seconds",
  FIRST_FRAME_SECONDS: "first_frame_seconds",
  SCREENS_LONG_TASKS: "screens_long_tasks",
  SCREENS_LONG_TASK_MS: "screens_long_task_ms",
  ROWS_DRAWN_SECONDS: "rows_drawn_seconds",
  ACCOUNT_SECONDS: "account_seconds",
  LOCAL_SECONDS: "local_seconds",
  STARTED_SECONDS: "started_seconds",
  INBOX_SECONDS: "inbox_seconds",
  SCREENS_SECONDS: "screens_seconds",
  KEPT_SECONDS: "kept_seconds",
  KEPT_TOLD_SECONDS: "kept_told_seconds",
  KEPT_ROWS_SECONDS: "kept_rows_seconds",
  INBOX_SENT_SECONDS: "inbox_sent_seconds",
  INBOX_ANSWERED_SECONDS: "inbox_answered_seconds",
  GATE_ACCESS_SECONDS: "gate_access_seconds",
  GATE_TASKS_SECONDS: "gate_tasks_seconds",
  GATE_WORKSPACES_SECONDS: "gate_workspaces_seconds",
  GATE_AGENTS_SECONDS: "gate_agents_seconds",
  GATE_OPEN_SECONDS: "gate_open_seconds",
  ACTIVE_SECONDS: "active_seconds",
  DELIVERIES: "deliveries",
  INBOX_THREADS: "inbox_threads",
  KEPT_STORE: "kept_store",
  KEPT_MB: "kept_mb",
  EVICTED_KINDS: "evicted_kinds",
  ROW_KIND: "row_kind",
  DROPPED: "dropped",
  APP_BUILD: "app_build",
  FIRST_ROWS: "first_rows",
  LANDING: "landing",
  BUILD_LAUNCH: "build_launch",
  READY_AFTER: "ready_after",
  INBOX_READ: "inbox_read",
  TASKS_READ: "tasks_read",
  WORKSPACES_READ: "workspaces_read",
  START_MS: "start_ms",
  STAND_MS: "stand_ms",
  OPEN_ORDER: "open_order",
  BUSY_MS: "busy_ms",
  PAGE_DATA: "page_data",
  TRANSCRIPT: "transcript",
  READ_MS: "read_ms",
  SHOWN_MS: "shown_ms",
  PAGE_VERSION: "page_version",
  PICTURE_FROM: "picture_from",
  PICTURE_KIND: "picture_kind",
  PICTURE_BYTES: "picture_bytes",
  SOURCE_MS: "source_ms",
  DISPLAY_MS: "display_ms",
  LAUNCHED_IN: "launched_in",
  LONG_TASKS: "long_tasks",
  LONG_TASK_MS: "long_task_ms",
  COLD_READS: "cold_reads",
  COLD_READ_MS: "cold_read_ms",
  LOAD_WINDOW: "load_window",
  KIND: "kind",
  SIZE_BUCKET: "size_bucket",
  TAP_MS: "tap_ms",
  PRESSES: "presses",
  CHAT_MESSAGES: "chat_messages",
  TRANSCRIPT_MESSAGES: "transcript_messages",
  LONGEST_TASK_MS: "longest_task_ms",
  AWAY_SECONDS: "away_seconds",
  PULL_REQUEST_MS: "pull_request_ms",
  CHECKS_MS: "checks_ms",
  CONVERSATION_MS: "conversation_ms",
  HEADING_FROM: "heading_from",
  OPENED_FROM: "opened_from",
  LAG_MS: "lag_ms",
  LONGEST_LAG_MS: "longest_lag_ms",
  KEYS: "keys",
  KEY_SURFACE: "key_surface",
  MENU_MS: "menu_ms",
  FILE_PROTECTION: "file_protection",
  PROTECTED_DATA: "protected_data",
  KEPT_OPENED: "kept_opened",
  SETUP_STEP: "setup_step",
  SETUP_OUTCOME: "setup_outcome",
  SETUP_AUDIENCE: "setup_audience",
  SETUP_WAY: "setup_way",
  PALETTE_KIND: "palette_kind",
  PALETTE_FILTER: "palette_filter",
  MENTION_KIND: "mention_kind",
  MENTION_SOURCE: "mention_source",
  HAD_QUERY: "had_query",
  PROVIDER: "provider",
  CREDENTIAL_KIND: "credential_kind",
  REJECTION_STAGE: "rejection_stage",
  REJECTION_REASON: "rejection_reason",
  TIP: "tip",
  TIP_OUTCOME: "tip_outcome",
  SHARE_SURFACE: "share_surface",
  SHARE_STOPPED_BY: "share_stopped_by",
} as const;

type ProductEventProperty = (typeof PRODUCT_EVENT_PROPERTY)[keyof typeof PRODUCT_EVENT_PROPERTY];

export const PRODUCT_ACCOUNT_ACTION = {
  SIGN_IN_START: "sign_in_start",
  SIGN_IN_CANCEL: "sign_in_cancel",
  SIGN_OUT: "sign_out",
  DELETE: "delete",
} as const;

export type ProductAccountAction =
  (typeof PRODUCT_ACCOUNT_ACTION)[keyof typeof PRODUCT_ACCOUNT_ACTION];

export const ProductAccountActionSchema = Schema.Literals(Object.values(PRODUCT_ACCOUNT_ACTION));

export const PRODUCT_UPDATE_ACTION = {
  CHECK: "check",
  INSTALL: "install",
  IDLE_INSTALL: "idle_install",
  RELEASE_OPEN: "release_open",
  CHANGELOG_OPEN: "changelog_open",
} as const;

type ProductUpdateAction = (typeof PRODUCT_UPDATE_ACTION)[keyof typeof PRODUCT_UPDATE_ACTION];

export const PRODUCT_UPDATE_FAILURE = {
  READ_ONLY_VOLUME: "read_only_volume",
  SIGNATURE: "signature",
  OTHER: "other",
} as const;

export type ProductUpdateFailure =
  (typeof PRODUCT_UPDATE_FAILURE)[keyof typeof PRODUCT_UPDATE_FAILURE];

const PRODUCT_PANEL_TAB = {
  TASKS: APP_PANEL_TAB.TASKS,
  SETTINGS: APP_PANEL_TAB.SETTINGS,
} as const satisfies Record<string, AppPanelTab>;

type ProductPanelTab = (typeof PRODUCT_PANEL_TAB)[keyof typeof PRODUCT_PANEL_TAB];

export const PRODUCT_SETTINGS_VIEW = {
  ROOT: "root",
  VOICE: "voice",
  APPEARANCE: "appearance",
  SHORTCUTS: "shortcuts",
  CONNECTIONS: "connections",
  MEMORY: "memory",
  AGENTS: "agents",
  HOSTS: "hosts",
  MACHINES: "machines",
  INTEGRATIONS: "integrations",
  MCP: "mcp",
  CLI: "cli",
  SKILLS: "skills",
  API_KEYS: "api_keys",
  PLAN_TEMPLATE: "plan_template",
  WORKSPACE: "workspace",
  ENVIRONMENT: "environment",
  USAGE: "usage",
  BILLING: "billing",
  CLOUD_SETUP: "cloud_setup",
  ACCOUNT: "account",
  PREFERENCES: "preferences",
  NOTIFICATIONS: "notifications",
  THIS_MAC: "this_mac",
  EXPERIMENTAL: "experimental",
  ABOUT: "about",
} as const;

export type ProductSettingsView =
  (typeof PRODUCT_SETTINGS_VIEW)[keyof typeof PRODUCT_SETTINGS_VIEW];

export const PRODUCT_SEARCH_SURFACE = {
  SETTINGS: "settings",
} as const;

type ProductSearchSurface = (typeof PRODUCT_SEARCH_SURFACE)[keyof typeof PRODUCT_SEARCH_SURFACE];

export const PRODUCT_SURFACE = {
  HOME: "home",
  TASK: "task",
  VERSION_HISTORY: "version_history",
  INBOX: "inbox",
  TASKS: "tasks",
  CHANNEL: "channel",
  THREAD: "thread",
  AGENT: "agent",
  MANAGER: "manager",
  SUBAGENT: "subagent",
  PERSON: "person",
  AUTOMATIONS: "automations",
  MACHINES: "machines",
  BOARD: "board",
  ADMIN: "admin",
  SETTINGS: "settings",
  COMMENTS: "comments",
  PULL_REQUEST: "pull_request",
  FILES: "files",
  TERMINAL: "terminal",
  BROWSER: "browser",
  PAGE: "page",
  MERGE_QUEUE: "merge_queue",
  SEARCH: "search",
  DMS: "dms",
} as const;

export type ProductSurface = (typeof PRODUCT_SURFACE)[keyof typeof PRODUCT_SURFACE];

export const PRODUCT_LAYOUT = {
  WIDE: "wide",
  NARROW: "narrow",
} as const;

export type ProductLayout = (typeof PRODUCT_LAYOUT)[keyof typeof PRODUCT_LAYOUT];

export const PRODUCT_PERMISSION_RESULT = {
  GRANTED: "granted",
  DENIED: "denied",
} as const;

export type ProductPermissionResult =
  (typeof PRODUCT_PERMISSION_RESULT)[keyof typeof PRODUCT_PERMISSION_RESULT];

export const PRODUCT_SETTING_VALUE = {
  ON: "on",
  OFF: "off",
  SET: "set",
  CLEARED: "cleared",
} as const;

export type ProductSettingValue =
  (typeof PRODUCT_SETTING_VALUE)[keyof typeof PRODUCT_SETTING_VALUE];

export const ProductSettingValueSchema = Schema.Literals(Object.values(PRODUCT_SETTING_VALUE));

export const PRODUCT_EXPERIMENT = {
  BROWSER: "browser",
  CHAT: "chat",
  FACTORY: "factory",
  AUTOMATIONS: "automations",
  MACHINES: "machines",
  CODE_REVIEW: "code-review",
  VIDEO_CALLS: "video-calls",
  MEMORY: "memory",
  ISSUES: "issues",
  SECTIONS: "sections",
  GITHUB_TOKEN: "github-token",
  INBOX_FIRST: "inbox-first",
  LOCAL_AGENTS: "local-agents",
  CHANNELS: "channels",
  PILOT: "pilot",
  SKILLS: "skills",
  BRING_YOUR_OWN_HOST: "bring-your-own-host",
  SEVERAL_REPOSITORIES: "several-repositories",
  DESCRIPTIONS: "descriptions",
  REWIND_FILES: "rewind-files",
  TURN_END: "turn-end",
  PLANS: "plans",
  CHAT_ON_THE_RIGHT: "chat-on-the-right",
  RUN_ACTIONS: "run-actions",
  MERGE_QUEUE: "merge-queue",
  TURN_CHANGES: "turn-changes",
  REPLY_BUTTONS: "reply-buttons",
  QUIET_TASK_NUDGES: "quiet-task-nudges",
  INBOX_VIEWS: "inbox-views",
  INBOX_PRIORITY_VIEW: "inbox-priority-view",
  INBOX_FOCUS_VIEW: "inbox-focus-view",
  SANDBOX_INSTABOX: "sandbox-instabox",
  INBOX_MAIL_VIEW: "inbox-mail-view",
  TIPS: "tips",
  SCREEN_SHARE: "screen-share",
  FOLLOWING: "following",
  COMPUTER_USE: "computer-use",
  VOICE: "voice",
  GOALS: "goals",
  MOVE_AGENTS: "move-agents",
  CURSOR: "cursor",
  MANAGERS: "managers",
  INBOX_FEED: "inbox-feed",
  HARNESS_SWITCH: "harness-switch",
  GEMINI: "gemini",
  INSTANT_SURFACES: "instant-surfaces",
  UNIFIED_SURFACES: "unified-surfaces",
  CUSTOM_MCP_SERVERS: "custom-mcp-servers",
  MANAGER_ACTS_FOR_ASKER: "manager-acts-for-asker",
  STARTER_TASKS: "starter-tasks",
  HOST_VMS: "host-vms",
} as const;

export type ProductExperiment =
  | (typeof PRODUCT_EXPERIMENT)[keyof typeof PRODUCT_EXPERIMENT]
  | SyncSwitch;

export const PRODUCT_EXPERIMENT_SCOPE = {
  WORKSPACE: "workspace",
  ACCOUNT: "account",
} as const;

export type ProductExperimentScope =
  (typeof PRODUCT_EXPERIMENT_SCOPE)[keyof typeof PRODUCT_EXPERIMENT_SCOPE];

const PRODUCT_SESSION_COUNT_BUCKET = {
  NONE: 0,
  ONE: 1,
  FEW: 2,
  SEVERAL: 5,
  MANY: 10,
  CROWD: 25,
} as const;

export type ProductSessionCountBucket =
  (typeof PRODUCT_SESSION_COUNT_BUCKET)[keyof typeof PRODUCT_SESSION_COUNT_BUCKET];

const PRODUCT_SESSION_COUNT_LADDER: readonly ProductSessionCountBucket[] = Object.values(
  PRODUCT_SESSION_COUNT_BUCKET,
).sort((left, right) => right - left);

export function productSessionCountBucket(count: number): ProductSessionCountBucket {
  if (!Number.isFinite(count)) return PRODUCT_SESSION_COUNT_BUCKET.NONE;

  return (
    PRODUCT_SESSION_COUNT_LADDER.find((rung) => count >= rung) ?? PRODUCT_SESSION_COUNT_BUCKET.NONE
  );
}

const PRODUCT_ELAPSED_SECONDS = {
  NONE: 0,
  BLINK: 5,
  MOMENT: 15,
  HALF_MINUTE: 30,
  MINUTE: 60,
  MINUTES: 120,
  FIVE_MINUTES: 300,
  TEN_MINUTES: 600,
  HALF_HOUR: 1800,
  HOUR: 3600,
} as const;

export type ProductElapsedSeconds =
  (typeof PRODUCT_ELAPSED_SECONDS)[keyof typeof PRODUCT_ELAPSED_SECONDS];

const PRODUCT_ELAPSED_LADDER: readonly ProductElapsedSeconds[] = Object.values(
  PRODUCT_ELAPSED_SECONDS,
).sort((left, right) => right - left);

export function productElapsedSeconds(milliseconds: number): ProductElapsedSeconds {
  const seconds = milliseconds / 1000;

  if (!Number.isFinite(seconds)) return PRODUCT_ELAPSED_SECONDS.NONE;

  return PRODUCT_ELAPSED_LADDER.find((rung) => seconds >= rung) ?? PRODUCT_ELAPSED_SECONDS.NONE;
}

const PRODUCT_LAUNCH_SECONDS = {
  UNDER_A_FIFTH: 0,
  ONE_FIFTH: 0.2,
  TWO_FIFTHS: 0.4,
  THREE_FIFTHS: 0.6,
  FOUR_FIFTHS: 0.8,
  ONE: 1,
  ONE_AND_A_QUARTER: 1.25,
  ONE_AND_A_HALF: 1.5,
  TWO: 2,
  TWO_AND_A_HALF: 2.5,
  THREE: 3,
  FOUR: 4,
  FIVE: 5,
  EIGHT: 8,
  THIRTEEN: 13,
  TWENTY: 20,
} as const;

export type ProductLaunchSeconds =
  (typeof PRODUCT_LAUNCH_SECONDS)[keyof typeof PRODUCT_LAUNCH_SECONDS];

export const PRODUCT_FIRST_ROWS = {
  KEPT: "kept",
  FEED: "feed",
} as const;

export type ProductFirstRows = (typeof PRODUCT_FIRST_ROWS)[keyof typeof PRODUCT_FIRST_ROWS];

export const PRODUCT_KEPT_STORE = {
  DISK: "disk",
  MEMORY: "memory",
} as const;

export type ProductKeptStore = (typeof PRODUCT_KEPT_STORE)[keyof typeof PRODUCT_KEPT_STORE];

export const PRODUCT_FILE_PROTECTION = {
  UNTIL_FIRST_UNLOCK: "until_first_unlock",
  COMPLETE: "complete",
  COMPLETE_UNLESS_OPEN: "complete_unless_open",
  NONE: "none",
} as const;

export type ProductFileProtection =
  (typeof PRODUCT_FILE_PROTECTION)[keyof typeof PRODUCT_FILE_PROTECTION];

export const PRODUCT_PROTECTED_DATA = {
  AVAILABLE: "available",
  UNAVAILABLE: "unavailable",
} as const;

type ProductProtectedData = (typeof PRODUCT_PROTECTED_DATA)[keyof typeof PRODUCT_PROTECTED_DATA];

export const PRODUCT_KEPT_OPENED = {
  OPENED: "opened",
  FAILED: "failed",
} as const;

export type ProductKeptOpened = (typeof PRODUCT_KEPT_OPENED)[keyof typeof PRODUCT_KEPT_OPENED];

export const PRODUCT_SETUP_STEP = {
  WELCOME: "welcome",
  SURVEY: "survey",
  JOINING: "joining",
  TEAM: "team",
  AGENT: "agent",
  GITHUB: "github",
  MAC: "mac",
} as const;

export type ProductSetupStep = (typeof PRODUCT_SETUP_STEP)[keyof typeof PRODUCT_SETUP_STEP];

export const PRODUCT_SETUP_OUTCOME = {
  SHOWN: "shown",
  DONE: "done",
  SKIPPED: "skipped",
} as const;

export type ProductSetupOutcome =
  (typeof PRODUCT_SETUP_OUTCOME)[keyof typeof PRODUCT_SETUP_OUTCOME];

export const PRODUCT_SETUP_AUDIENCE = {
  ME: "me",
  TEAM: "team",
  INVITED: "invited",
} as const;

export type ProductSetupAudience =
  (typeof PRODUCT_SETUP_AUDIENCE)[keyof typeof PRODUCT_SETUP_AUDIENCE];

export const PRODUCT_SETUP_WAY = {
  CLAUDE_PLAN: "claude_plan",
  CHATGPT_PLAN: "chatgpt_plan",
  GEMINI_PLAN: "gemini_plan",
  API_KEY: "api_key",
  GITHUB_APP: "github_app",
  GITHUB_TOKEN: "github_token",
} as const;

export type ProductSetupWay = (typeof PRODUCT_SETUP_WAY)[keyof typeof PRODUCT_SETUP_WAY];

export const PRODUCT_PALETTE_KIND = {
  AGENTS: "agents",
  INBOX: "inbox",
  MESSAGES: "messages",
  COMMANDS: "commands",
  SETTINGS: "settings",
  AUTOMATIONS: "automations",
  TASKS: "tasks",
  THIS_TASK: "this_task",
  PEOPLE: "people",
  FILES: "files",
  RECENT: "recent",
  MANAGERS: "managers",
  GO_TO: "go_to",
} as const;

export type ProductPaletteKind = (typeof PRODUCT_PALETTE_KIND)[keyof typeof PRODUCT_PALETTE_KIND];

export const PRODUCT_PALETTE_FILTER = {
  ALL: "all",
  AGENTS: "agents",
  INBOX: "inbox",
  MESSAGES: "messages",
  COMMANDS: "commands",
  SETTINGS: "settings",
  AUTOMATIONS: "automations",
  TASKS: "tasks",
  THIS_TASK: "this_task",
  PEOPLE: "people",
  FILES: "files",
} as const;

export type ProductPaletteFilter =
  (typeof PRODUCT_PALETTE_FILTER)[keyof typeof PRODUCT_PALETTE_FILTER];

export const PRODUCT_MENTION_KIND = {
  AGENT: "agent",
  TASK: "task",
  PERSON: "person",
  SECTION: "section",
  PAGE: "page",
  FILE: "file",
  FOLDER: "folder",
  THREAD: "thread",
  AUTOMATION: "automation",
  PULL_REQUEST: "pull_request",
  SKILL: "skill",
  DATE: "date",
  MACHINE: "machine",
  APP: "app",
  COMPUTER: "computer",
  SERVER: "server",
  TOOL: "tool",
} as const;

export type ProductMentionKind = (typeof PRODUCT_MENTION_KIND)[keyof typeof PRODUCT_MENTION_KIND];

const PRODUCT_MENTION_KIND_OF_OFFER = {
  agent: PRODUCT_MENTION_KIND.AGENT,
  task: PRODUCT_MENTION_KIND.TASK,
  person: PRODUCT_MENTION_KIND.PERSON,
  section: PRODUCT_MENTION_KIND.SECTION,
  page: PRODUCT_MENTION_KIND.PAGE,
  file: PRODUCT_MENTION_KIND.FILE,
  folder: PRODUCT_MENTION_KIND.FOLDER,
  thread: PRODUCT_MENTION_KIND.THREAD,
  automation: PRODUCT_MENTION_KIND.AUTOMATION,
  "pull-request": PRODUCT_MENTION_KIND.PULL_REQUEST,
  skill: PRODUCT_MENTION_KIND.SKILL,
  date: PRODUCT_MENTION_KIND.DATE,
  machine: PRODUCT_MENTION_KIND.MACHINE,
  app: PRODUCT_MENTION_KIND.APP,
  computer: PRODUCT_MENTION_KIND.COMPUTER,
  server: PRODUCT_MENTION_KIND.SERVER,
  tool: PRODUCT_MENTION_KIND.TOOL,
} as const satisfies Record<MentionOfferKind, ProductMentionKind>;

export function productMentionKind(kind: MentionOfferKind): ProductMentionKind {
  return PRODUCT_MENTION_KIND_OF_OFFER[kind];
}

export const PRODUCT_MENTION_SOURCE = {
  SUGGESTED: "suggested",
  SEARCH: "search",
  NARROWED: "narrowed",
} as const;

export type ProductMentionSource =
  (typeof PRODUCT_MENTION_SOURCE)[keyof typeof PRODUCT_MENTION_SOURCE];

export const PRODUCT_TIP = {
  COMMAND_PALETTE: "command-palette",
  CHIEF_OF_STAFF: "chief-of-staff",
  INBOX_KEYS: "inbox-keys",
  MENTIONS: "mentions",
  WORKING_STYLE: "working-style",
  AUTOMATIONS: "automations",
  SLACK_MANAGERS: "slack-managers",
  IPHONE: "iphone",
} as const;

export type ProductTip = (typeof PRODUCT_TIP)[keyof typeof PRODUCT_TIP];

export const PRODUCT_TIP_OUTCOME = {
  SHOWN: "shown",
  DISMISSED: "dismissed",
  TRIED: "tried",
  USED: "used",
} as const;

export type ProductTipOutcome = (typeof PRODUCT_TIP_OUTCOME)[keyof typeof PRODUCT_TIP_OUTCOME];

export const PRODUCT_SHARE_SURFACE = {
  WINDOW: "window",
  SCREEN: "screen",
  TAB: "tab",
} as const;

export type ProductShareSurface =
  (typeof PRODUCT_SHARE_SURFACE)[keyof typeof PRODUCT_SHARE_SURFACE];

export const PRODUCT_SHARE_STOPPED_BY = {
  MEMBER: "member",
  OS: "os",
  CALL_END: "call_end",
} as const;

export type ProductShareStoppedBy =
  (typeof PRODUCT_SHARE_STOPPED_BY)[keyof typeof PRODUCT_SHARE_STOPPED_BY];

export const PRODUCT_LANDING = {
  HOME: "home",
  CHIEF: "chief",
  INBOX: "inbox",
  OTHER: "other",
} as const;

export type ProductLanding = (typeof PRODUCT_LANDING)[keyof typeof PRODUCT_LANDING];

export const PRODUCT_BUILD_LAUNCH = {
  FIRST: "first",
  LATER: "later",
} as const;

export type ProductBuildLaunch = (typeof PRODUCT_BUILD_LAUNCH)[keyof typeof PRODUCT_BUILD_LAUNCH];

export const PRODUCT_READY_AFTER = {
  LAUNCH: "launch",
  SIGN_IN: "sign_in",
  FRONT: "front",
} as const;

export type ProductReadyAfter = (typeof PRODUCT_READY_AFTER)[keyof typeof PRODUCT_READY_AFTER];

export const PRODUCT_LAUNCHED_IN = {
  FRONT: "front",
  BACKGROUND: "background",
} as const;

export type ProductLaunchedIn = (typeof PRODUCT_LAUNCHED_IN)[keyof typeof PRODUCT_LAUNCHED_IN];

export const PRODUCT_READ_STATE = {
  OUT: "out",
  KEPT: "kept",
  ANSWERED: "answered",
  FAILED: "failed",
} as const;

export type ProductReadState = (typeof PRODUCT_READ_STATE)[keyof typeof PRODUCT_READ_STATE];

export const PRODUCT_ROW_KIND = {
  TASK_LIST_TASKS: "task_list_tasks",
  TASK_LIST_AGENTS: "task_list_agents",
  INBOX_STAMPS: "inbox_stamps",
  INBOX_ITEMS: "inbox_items",
  INBOX_MESSAGES: "inbox_messages",
  INBOX_FILES: "inbox_files",
} as const;

export type ProductRowKind = (typeof PRODUCT_ROW_KIND)[keyof typeof PRODUCT_ROW_KIND];

const PRODUCT_LAUNCH_LADDER: readonly ProductLaunchSeconds[] = Object.values(
  PRODUCT_LAUNCH_SECONDS,
).sort((left, right) => right - left);

export function productLaunchSeconds(milliseconds: number): ProductLaunchSeconds {
  const seconds = milliseconds / 1000;

  if (!Number.isFinite(seconds)) return PRODUCT_LAUNCH_SECONDS.UNDER_A_FIFTH;

  return (
    PRODUCT_LAUNCH_LADDER.find((rung) => seconds >= rung) ?? PRODUCT_LAUNCH_SECONDS.UNDER_A_FIFTH
  );
}

const PRODUCT_DRAWN_MS = {
  UNDER_100: 0,
  MS_100: 100,
  MS_200: 200,
  MS_300: 300,
  MS_500: 500,
  MS_800: 800,
  MS_1300: 1300,
  MS_2000: 2000,
  MS_3000: 3000,
  MS_5000: 5000,
} as const;

export type ProductDrawnMilliseconds = (typeof PRODUCT_DRAWN_MS)[keyof typeof PRODUCT_DRAWN_MS];

const PRODUCT_DRAWN_LADDER: readonly ProductDrawnMilliseconds[] = Object.values(
  PRODUCT_DRAWN_MS,
).sort((left, right) => right - left);

export function productDrawnMilliseconds(milliseconds: number): ProductDrawnMilliseconds {
  if (!Number.isFinite(milliseconds)) return PRODUCT_DRAWN_MS.UNDER_100;

  return PRODUCT_DRAWN_LADDER.find((rung) => milliseconds >= rung) ?? PRODUCT_DRAWN_MS.UNDER_100;
}

export const PRODUCT_REPLY_KIND = {
  WORDS: "words",
  PICTURES: "pictures",
} as const;

export type ProductReplyKind = (typeof PRODUCT_REPLY_KIND)[keyof typeof PRODUCT_REPLY_KIND];

const PRODUCT_OPEN_MS = {
  UNDER_100: 0,
  MS_100: 100,
  MS_200: 200,
  MS_300: 300,
  MS_400: 400,
  MS_500: 500,
  MS_600: 600,
  MS_700: 700,
  MS_800: 800,
  MS_900: 900,
  MS_1000: 1000,
  MS_1250: 1250,
  MS_1500: 1500,
  MS_1750: 1750,
  MS_2000: 2000,
  MS_2250: 2250,
  MS_2500: 2500,
  MS_2750: 2750,
  MS_3000: 3000,
  MS_4000: 4000,
  MS_5000: 5000,
} as const;

export type ProductOpenMilliseconds = (typeof PRODUCT_OPEN_MS)[keyof typeof PRODUCT_OPEN_MS];

const PRODUCT_OPEN_LADDER: readonly ProductOpenMilliseconds[] = Object.values(PRODUCT_OPEN_MS).sort(
  (left, right) => right - left,
);

export function productOpenMilliseconds(milliseconds: number): ProductOpenMilliseconds {
  if (!Number.isFinite(milliseconds)) return PRODUCT_OPEN_MS.UNDER_100;

  return PRODUCT_OPEN_LADDER.find((rung) => milliseconds >= rung) ?? PRODUCT_OPEN_MS.UNDER_100;
}

const PRODUCT_LOAD_COUNT = {
  NONE: 0,
  ONE: 1,
  FEW: 3,
  TENS: 10,
  THIRTY: 30,
  HUNDRED: 100,
  HUNDREDS: 300,
} as const;

export type ProductLoadCount = (typeof PRODUCT_LOAD_COUNT)[keyof typeof PRODUCT_LOAD_COUNT];

const PRODUCT_LOAD_COUNT_LADDER: readonly ProductLoadCount[] = Object.values(
  PRODUCT_LOAD_COUNT,
).sort((left, right) => right - left);

export function productLoadCount(count: number): ProductLoadCount {
  if (!Number.isFinite(count)) return PRODUCT_LOAD_COUNT.NONE;

  return PRODUCT_LOAD_COUNT_LADDER.find((rung) => count >= rung) ?? PRODUCT_LOAD_COUNT.NONE;
}

const PRODUCT_THREAD_COUNT = {
  NONE: 0,
  ONE: 1,
  TENS: 10,
  HUNDRED: 100,
  HUNDREDS: 300,
  THOUSAND: 1000,
  THOUSANDS: 3000,
  TEN_THOUSAND: 10000,
  TENS_OF_THOUSANDS: 30000,
} as const;

export type ProductThreadCount = (typeof PRODUCT_THREAD_COUNT)[keyof typeof PRODUCT_THREAD_COUNT];

const PRODUCT_THREAD_COUNT_LADDER: readonly ProductThreadCount[] = Object.values(
  PRODUCT_THREAD_COUNT,
).sort((left, right) => right - left);

export function productThreadCount(count: number): ProductThreadCount {
  if (!Number.isFinite(count)) return PRODUCT_THREAD_COUNT.NONE;

  return PRODUCT_THREAD_COUNT_LADDER.find((rung) => count >= rung) ?? PRODUCT_THREAD_COUNT.NONE;
}

const PRODUCT_KEPT_MEGABYTES = {
  NONE: 0,
  ONE: 1,
  TEN: 10,
  QUARTER_HUNDRED: 25,
  HALF_HUNDRED: 50,
  HUNDRED: 100,
  TWO_HUNDRED: 200,
  FOUR_HUNDRED: 400,
  EIGHT_HUNDRED: 800,
} as const;

export type ProductKeptMegabytes =
  (typeof PRODUCT_KEPT_MEGABYTES)[keyof typeof PRODUCT_KEPT_MEGABYTES];

const PRODUCT_KEPT_MEGABYTES_LADDER: readonly ProductKeptMegabytes[] = Object.values(
  PRODUCT_KEPT_MEGABYTES,
).sort((left, right) => right - left);

export function productKeptMegabytes(bytes: number): ProductKeptMegabytes {
  if (!Number.isFinite(bytes)) return PRODUCT_KEPT_MEGABYTES.NONE;
  const megabytes = bytes / 1_000_000;

  return (
    PRODUCT_KEPT_MEGABYTES_LADDER.find((rung) => megabytes >= rung) ?? PRODUCT_KEPT_MEGABYTES.NONE
  );
}

export function productResumeCounted(leftAt: number, launchWindowEnd: number): boolean {
  return leftAt >= launchWindowEnd;
}

export interface ProductLongTask {
  readonly startTime: number;
  readonly duration: number;
}

export interface ProductReturnWindow {
  readonly from: number;
  readonly to: number;
  readonly cameBack?: number | undefined;
}

export function productReturnHeld(tasks: readonly ProductLongTask[], window: ProductReturnWindow) {
  const { from, to, cameBack } = window;
  let count = 0;
  let ms = 0;
  let longest = 0;

  for (const task of tasks) {
    if (task.startTime < from || task.startTime >= to) continue;

    if (cameBack !== undefined && task.startTime + task.duration > cameBack) continue;
    count += 1;
    ms += task.duration;
    longest = Math.max(longest, task.duration);
  }

  return { count, ms, longest };
}

const PRODUCT_LOAD_MS = {
  UNDER_250: 0,
  MS_250: 250,
  MS_500: 500,
  S_1: 1000,
  S_2: 2000,
  S_5: 5000,
  S_10: 10_000,
  S_30: 30_000,
  S_60: 60_000,
  S_120: 120_000,
} as const;

export type ProductLoadMilliseconds = (typeof PRODUCT_LOAD_MS)[keyof typeof PRODUCT_LOAD_MS];

const PRODUCT_LOAD_MS_LADDER: readonly ProductLoadMilliseconds[] = Object.values(
  PRODUCT_LOAD_MS,
).sort((left, right) => right - left);

export function productLoadMilliseconds(milliseconds: number): ProductLoadMilliseconds {
  if (!Number.isFinite(milliseconds)) return PRODUCT_LOAD_MS.UNDER_250;

  return PRODUCT_LOAD_MS_LADDER.find((rung) => milliseconds >= rung) ?? PRODUCT_LOAD_MS.UNDER_250;
}

const PRODUCT_LAG_MS = {
  UNDER_4: 0,
  MS_4: 4,
  MS_8: 8,
  MS_16: 16,
  MS_25: 25,
  MS_33: 33,
  MS_50: 50,
  MS_75: 75,
  MS_100: 100,
  MS_150: 150,
  MS_200: 200,
  MS_300: 300,
  MS_400: 400,
  MS_500: 500,
  MS_600: 600,
  MS_750: 750,
  MS_1000: 1000,
  MS_1500: 1500,
  MS_2000: 2000,
  MS_3000: 3000,
  MS_5000: 5000,
  MS_10000: 10_000,
} as const;

export type ProductLagMilliseconds = (typeof PRODUCT_LAG_MS)[keyof typeof PRODUCT_LAG_MS];

const PRODUCT_LAG_LADDER: readonly ProductLagMilliseconds[] = Object.values(PRODUCT_LAG_MS).sort(
  (left, right) => right - left,
);

export function productLagMilliseconds(milliseconds: number): ProductLagMilliseconds {
  if (!Number.isFinite(milliseconds)) return PRODUCT_LAG_MS.UNDER_4;

  return PRODUCT_LAG_LADDER.find((rung) => milliseconds >= rung) ?? PRODUCT_LAG_MS.UNDER_4;
}

export const PRODUCT_LOAD_WINDOW = {
  WHOLE: "whole",
  CUT_SHORT: "cut_short",
} as const;

export type ProductLoadWindow = (typeof PRODUCT_LOAD_WINDOW)[keyof typeof PRODUCT_LOAD_WINDOW];

export const PRODUCT_OPEN_ORDER = {
  FIRST: "first",
  LATER: "later",
} as const;

export type ProductOpenOrder = (typeof PRODUCT_OPEN_ORDER)[keyof typeof PRODUCT_OPEN_ORDER];

export const PRODUCT_PAGE_DATA = {
  HELD: "held",
  READ: "read",
} as const;

export type ProductPageData = (typeof PRODUCT_PAGE_DATA)[keyof typeof PRODUCT_PAGE_DATA];

export const PRODUCT_PAGE_VERSION = {
  NAMED: "named",
  NEWEST: "newest",
} as const;

export type ProductPageVersion = (typeof PRODUCT_PAGE_VERSION)[keyof typeof PRODUCT_PAGE_VERSION];

export const PRODUCT_HEADING_FROM = {
  ROW: "row",
  READ: "read",
} as const;

export type ProductHeadingFrom = (typeof PRODUCT_HEADING_FROM)[keyof typeof PRODUCT_HEADING_FROM];

export const PRODUCT_OPENED_FROM = {
  ROW: "row",
  DOCK_INBOX: "dock_inbox",
  DOCK_PULL_REQUEST: "dock_pull_request",
} as const;

export type ProductOpenedFrom = (typeof PRODUCT_OPENED_FROM)[keyof typeof PRODUCT_OPENED_FROM];

export const PRODUCT_KEY_SURFACE = {
  THREAD_REPLY: "thread_reply",
  AGENT: "agent",
  NEW_TASK: "new_task",
  NEW_AGENT: "new_agent",
  INBOX_ASK: "inbox_ask",
} as const;

export type ProductKeySurface = (typeof PRODUCT_KEY_SURFACE)[keyof typeof PRODUCT_KEY_SURFACE];

export const PRODUCT_PICTURE_FROM = {
  KEPT: "kept",
  DOWNLOADED: "downloaded",
  READ: "read",
} as const;

export type ProductPictureFrom = (typeof PRODUCT_PICTURE_FROM)[keyof typeof PRODUCT_PICTURE_FROM];

export const PRODUCT_PICTURE_KIND = {
  AGENT: "agent",
  INBOX: "inbox",
  DESCRIPTION: "description",
  COMMENT: "comment",
} as const;

export type ProductPictureKind = (typeof PRODUCT_PICTURE_KIND)[keyof typeof PRODUCT_PICTURE_KIND];

export const PRODUCT_PICTURE_BYTES = {
  UNDER_100K: "under_100k",
  UNDER_500K: "under_500k",
  UNDER_1M: "under_1m",
  UNDER_3M: "under_3m",
  AT_LEAST_3M: "at_least_3m",
} as const;

export type ProductPictureBytes =
  (typeof PRODUCT_PICTURE_BYTES)[keyof typeof PRODUCT_PICTURE_BYTES];

const PRODUCT_PICTURE_BYTES_LADDER: readonly (readonly [number, ProductPictureBytes])[] = [
  [100 * 1024, PRODUCT_PICTURE_BYTES.UNDER_100K],
  [500 * 1024, PRODUCT_PICTURE_BYTES.UNDER_500K],
  [1024 * 1024, PRODUCT_PICTURE_BYTES.UNDER_1M],
  [3 * 1024 * 1024, PRODUCT_PICTURE_BYTES.UNDER_3M],
];

export function productPictureBytes(bytes: number): ProductPictureBytes {
  return (
    PRODUCT_PICTURE_BYTES_LADDER.find(([bound]) => bytes < bound)?.[1] ??
    PRODUCT_PICTURE_BYTES.AT_LEAST_3M
  );
}

export const PRODUCT_STANDING_FIELD = {
  STATUS: "status",
  PRIORITY: "priority",
  ASSIGNEE: "assignee",
} as const;

export type ProductStandingField =
  (typeof PRODUCT_STANDING_FIELD)[keyof typeof PRODUCT_STANDING_FIELD];

export const PRODUCT_ATTACHMENT_KIND = {
  IMAGE: "image",
  PDF: "pdf",
  TEXT: "text",
  VIDEO: "video",
  AUDIO: "audio",
  OTHER: "other",
} as const;

export type ProductAttachmentKind =
  (typeof PRODUCT_ATTACHMENT_KIND)[keyof typeof PRODUCT_ATTACHMENT_KIND];

export const PRODUCT_ATTACHMENT_SIZE = {
  UNDER_3MB: "under_3mb",
  FROM_3_TO_7MB: "3_to_7mb",
  FROM_7_TO_25MB: "7_to_25mb",
  FROM_25_TO_100MB: "25_to_100mb",
  FROM_100_TO_250MB: "100_to_250mb",
  OVER_250MB: "over_250mb",
} as const;

export type ProductAttachmentSize =
  (typeof PRODUCT_ATTACHMENT_SIZE)[keyof typeof PRODUCT_ATTACHMENT_SIZE];

const PRODUCT_ATTACHMENT_SIZE_LADDER: readonly (readonly [number, ProductAttachmentSize])[] = [
  [3_000_000, PRODUCT_ATTACHMENT_SIZE.UNDER_3MB],
  [7_000_000, PRODUCT_ATTACHMENT_SIZE.FROM_3_TO_7MB],
  [25_000_000, PRODUCT_ATTACHMENT_SIZE.FROM_7_TO_25MB],
  [100_000_000, PRODUCT_ATTACHMENT_SIZE.FROM_25_TO_100MB],
  [250_000_000, PRODUCT_ATTACHMENT_SIZE.FROM_100_TO_250MB],
];

export function productAttachmentSize(bytes: number): ProductAttachmentSize {
  return (
    PRODUCT_ATTACHMENT_SIZE_LADDER.find(([bound]) => bytes < bound)?.[1] ??
    PRODUCT_ATTACHMENT_SIZE.OVER_250MB
  );
}

interface ProductEventPropertyValue {
  [PRODUCT_EVENT_PROPERTY.APP_VERSION]: string;
  [PRODUCT_EVENT_PROPERTY.IMAGE_COUNT]: ProductSessionCountBucket;
  [PRODUCT_EVENT_PROPERTY.ACCOUNT_ACTION]: ProductAccountAction;
  [PRODUCT_EVENT_PROPERTY.UPDATE_ACTION]: ProductUpdateAction;
  [PRODUCT_EVENT_PROPERTY.UPDATE_FAILURE]: ProductUpdateFailure;
  [PRODUCT_EVENT_PROPERTY.PANEL_TAB]: ProductPanelTab;
  [PRODUCT_EVENT_PROPERTY.SETTINGS_VIEW]: ProductSettingsView;
  [PRODUCT_EVENT_PROPERTY.SEARCH_SURFACE]: ProductSearchSurface;
  [PRODUCT_EVENT_PROPERTY.SURFACE]: ProductSurface;
  [PRODUCT_EVENT_PROPERTY.LAYOUT]: ProductLayout;
  [PRODUCT_EVENT_PROPERTY.PERMISSION_RESULT]: ProductPermissionResult;
  [PRODUCT_EVENT_PROPERTY.SETTING_ID]: AppSettingId;
  [PRODUCT_EVENT_PROPERTY.SETTING_VALUE]: ProductSettingValue;
  [PRODUCT_EVENT_PROPERTY.EXPERIMENT]: ProductExperiment;
  [PRODUCT_EVENT_PROPERTY.EXPERIMENT_SCOPE]: ProductExperimentScope;
  [PRODUCT_EVENT_PROPERTY.MIRROR_STEP]: MirrorStep;
  [PRODUCT_EVENT_PROPERTY.MIRROR_FAILURE]: MirrorFailure;
  [PRODUCT_EVENT_PROPERTY.ATTEMPT]: ProductSessionCountBucket;
  [PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS]: ProductElapsedSeconds;
  [PRODUCT_EVENT_PROPERTY.LAUNCH_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.DRAWN_MS]: ProductDrawnMilliseconds;
  [PRODUCT_EVENT_PROPERTY.REPLY_KIND]: ProductReplyKind;
  [PRODUCT_EVENT_PROPERTY.STANDING_FIELD]: ProductStandingField;
  [PRODUCT_EVENT_PROPERTY.STANDING_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.PROCESS_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.EVALUATED_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.NATIVE_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.COMMITTED_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.FIRST_FRAME_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASKS]: ProductLoadCount;
  [PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASK_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.ROWS_DRAWN_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.ACCOUNT_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.LOCAL_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.STARTED_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.INBOX_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.SCREENS_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.KEPT_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.KEPT_TOLD_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.KEPT_ROWS_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.INBOX_SENT_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.INBOX_ANSWERED_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.GATE_ACCESS_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.GATE_TASKS_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.GATE_WORKSPACES_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.GATE_AGENTS_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.GATE_OPEN_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.ACTIVE_SECONDS]: ProductLaunchSeconds;
  [PRODUCT_EVENT_PROPERTY.DELIVERIES]: ProductSessionCountBucket;
  [PRODUCT_EVENT_PROPERTY.INBOX_THREADS]: ProductThreadCount;
  [PRODUCT_EVENT_PROPERTY.KEPT_STORE]: ProductKeptStore;
  [PRODUCT_EVENT_PROPERTY.KEPT_MB]: ProductKeptMegabytes;
  [PRODUCT_EVENT_PROPERTY.EVICTED_KINDS]: ProductSessionCountBucket;
  [PRODUCT_EVENT_PROPERTY.ROW_KIND]: ProductRowKind;
  [PRODUCT_EVENT_PROPERTY.DROPPED]: ProductSessionCountBucket;
  [PRODUCT_EVENT_PROPERTY.APP_BUILD]: string;
  [PRODUCT_EVENT_PROPERTY.FIRST_ROWS]: ProductFirstRows;
  [PRODUCT_EVENT_PROPERTY.LANDING]: ProductLanding;
  [PRODUCT_EVENT_PROPERTY.BUILD_LAUNCH]: ProductBuildLaunch;
  [PRODUCT_EVENT_PROPERTY.READY_AFTER]: ProductReadyAfter;
  [PRODUCT_EVENT_PROPERTY.LAUNCHED_IN]: ProductLaunchedIn;
  [PRODUCT_EVENT_PROPERTY.INBOX_READ]: ProductReadState;
  [PRODUCT_EVENT_PROPERTY.TASKS_READ]: ProductReadState;
  [PRODUCT_EVENT_PROPERTY.WORKSPACES_READ]: ProductReadState;
  [PRODUCT_EVENT_PROPERTY.START_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.STAND_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.OPEN_ORDER]: ProductOpenOrder;
  [PRODUCT_EVENT_PROPERTY.BUSY_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.PAGE_DATA]: ProductPageData;
  [PRODUCT_EVENT_PROPERTY.TRANSCRIPT]: ProductPageData;
  [PRODUCT_EVENT_PROPERTY.READ_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.SHOWN_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.PAGE_VERSION]: ProductPageVersion;
  [PRODUCT_EVENT_PROPERTY.PICTURE_FROM]: ProductPictureFrom;
  [PRODUCT_EVENT_PROPERTY.PICTURE_KIND]: ProductPictureKind;
  [PRODUCT_EVENT_PROPERTY.PICTURE_BYTES]: ProductPictureBytes;
  [PRODUCT_EVENT_PROPERTY.SOURCE_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.DISPLAY_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.LONG_TASKS]: ProductLoadCount;
  [PRODUCT_EVENT_PROPERTY.LONG_TASK_MS]: ProductLoadMilliseconds;
  [PRODUCT_EVENT_PROPERTY.COLD_READS]: ProductLoadCount;
  [PRODUCT_EVENT_PROPERTY.COLD_READ_MS]: ProductLoadMilliseconds;
  [PRODUCT_EVENT_PROPERTY.LOAD_WINDOW]: ProductLoadWindow;
  [PRODUCT_EVENT_PROPERTY.KIND]: ProductAttachmentKind;
  [PRODUCT_EVENT_PROPERTY.SIZE_BUCKET]: ProductAttachmentSize;
  [PRODUCT_EVENT_PROPERTY.TAP_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.PRESSES]: ProductLoadCount;
  [PRODUCT_EVENT_PROPERTY.CHAT_MESSAGES]: ProductLoadCount;
  [PRODUCT_EVENT_PROPERTY.TRANSCRIPT_MESSAGES]: ProductLoadCount;
  [PRODUCT_EVENT_PROPERTY.LONGEST_TASK_MS]: ProductLoadMilliseconds;
  [PRODUCT_EVENT_PROPERTY.AWAY_SECONDS]: ProductElapsedSeconds;
  [PRODUCT_EVENT_PROPERTY.PULL_REQUEST_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.CHECKS_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.CONVERSATION_MS]: ProductOpenMilliseconds;
  [PRODUCT_EVENT_PROPERTY.HEADING_FROM]: ProductHeadingFrom;
  [PRODUCT_EVENT_PROPERTY.OPENED_FROM]: ProductOpenedFrom;
  [PRODUCT_EVENT_PROPERTY.LAG_MS]: ProductLagMilliseconds;
  [PRODUCT_EVENT_PROPERTY.LONGEST_LAG_MS]: ProductLagMilliseconds;
  [PRODUCT_EVENT_PROPERTY.KEYS]: ProductLoadCount;
  [PRODUCT_EVENT_PROPERTY.KEY_SURFACE]: ProductKeySurface;
  [PRODUCT_EVENT_PROPERTY.MENU_MS]: ProductLagMilliseconds;
  [PRODUCT_EVENT_PROPERTY.FILE_PROTECTION]: ProductFileProtection;
  [PRODUCT_EVENT_PROPERTY.PROTECTED_DATA]: ProductProtectedData;
  [PRODUCT_EVENT_PROPERTY.KEPT_OPENED]: ProductKeptOpened;
  [PRODUCT_EVENT_PROPERTY.SETUP_STEP]: ProductSetupStep;
  [PRODUCT_EVENT_PROPERTY.SETUP_OUTCOME]: ProductSetupOutcome;
  [PRODUCT_EVENT_PROPERTY.SETUP_AUDIENCE]: ProductSetupAudience;
  [PRODUCT_EVENT_PROPERTY.SETUP_WAY]: ProductSetupWay;
  [PRODUCT_EVENT_PROPERTY.PALETTE_KIND]: ProductPaletteKind;
  [PRODUCT_EVENT_PROPERTY.PALETTE_FILTER]: ProductPaletteFilter;
  [PRODUCT_EVENT_PROPERTY.MENTION_KIND]: ProductMentionKind;
  [PRODUCT_EVENT_PROPERTY.MENTION_SOURCE]: ProductMentionSource;
  [PRODUCT_EVENT_PROPERTY.HAD_QUERY]: boolean;
  [PRODUCT_EVENT_PROPERTY.PROVIDER]: ProviderKeyProvider;
  [PRODUCT_EVENT_PROPERTY.CREDENTIAL_KIND]: CredentialSaveKind;
  [PRODUCT_EVENT_PROPERTY.REJECTION_STAGE]: KeyRejectionStage;
  [PRODUCT_EVENT_PROPERTY.REJECTION_REASON]: PastedKeyRejection;
  [PRODUCT_EVENT_PROPERTY.TIP]: ProductTip;
  [PRODUCT_EVENT_PROPERTY.TIP_OUTCOME]: ProductTipOutcome;
  [PRODUCT_EVENT_PROPERTY.SHARE_SURFACE]: ProductShareSurface;
  [PRODUCT_EVENT_PROPERTY.SHARE_STOPPED_BY]: ProductShareStoppedBy;
}

type EnumeratedProductEventProperty = Exclude<
  ProductEventProperty,
  | typeof PRODUCT_EVENT_PROPERTY.APP_VERSION
  | typeof PRODUCT_EVENT_PROPERTY.IMAGE_COUNT
  | typeof PRODUCT_EVENT_PROPERTY.EXPERIMENT_SCOPE
  | typeof PRODUCT_EVENT_PROPERTY.ATTEMPT
  | typeof PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.LAUNCH_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.DRAWN_MS
  | typeof PRODUCT_EVENT_PROPERTY.START_MS
  | typeof PRODUCT_EVENT_PROPERTY.STAND_MS
  | typeof PRODUCT_EVENT_PROPERTY.BUSY_MS
  | typeof PRODUCT_EVENT_PROPERTY.READ_MS
  | typeof PRODUCT_EVENT_PROPERTY.SHOWN_MS
  | typeof PRODUCT_EVENT_PROPERTY.SOURCE_MS
  | typeof PRODUCT_EVENT_PROPERTY.DISPLAY_MS
  | typeof PRODUCT_EVENT_PROPERTY.STANDING_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.PROCESS_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.EVALUATED_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.NATIVE_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.COMMITTED_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.FIRST_FRAME_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASKS
  | typeof PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASK_MS
  | typeof PRODUCT_EVENT_PROPERTY.ROWS_DRAWN_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.ACCOUNT_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.LOCAL_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.STARTED_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.INBOX_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.SCREENS_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.KEPT_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.KEPT_TOLD_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.KEPT_ROWS_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.INBOX_SENT_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.INBOX_ANSWERED_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.GATE_ACCESS_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.GATE_TASKS_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.GATE_WORKSPACES_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.GATE_AGENTS_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.GATE_OPEN_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.ACTIVE_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.DELIVERIES
  | typeof PRODUCT_EVENT_PROPERTY.INBOX_THREADS
  | typeof PRODUCT_EVENT_PROPERTY.DROPPED
  | typeof PRODUCT_EVENT_PROPERTY.KEPT_MB
  | typeof PRODUCT_EVENT_PROPERTY.EVICTED_KINDS
  | typeof PRODUCT_EVENT_PROPERTY.APP_BUILD
  | typeof PRODUCT_EVENT_PROPERTY.LONG_TASKS
  | typeof PRODUCT_EVENT_PROPERTY.LONG_TASK_MS
  | typeof PRODUCT_EVENT_PROPERTY.COLD_READS
  | typeof PRODUCT_EVENT_PROPERTY.COLD_READ_MS
  | typeof PRODUCT_EVENT_PROPERTY.TAP_MS
  | typeof PRODUCT_EVENT_PROPERTY.PRESSES
  | typeof PRODUCT_EVENT_PROPERTY.CHAT_MESSAGES
  | typeof PRODUCT_EVENT_PROPERTY.TRANSCRIPT_MESSAGES
  | typeof PRODUCT_EVENT_PROPERTY.LONGEST_TASK_MS
  | typeof PRODUCT_EVENT_PROPERTY.AWAY_SECONDS
  | typeof PRODUCT_EVENT_PROPERTY.PULL_REQUEST_MS
  | typeof PRODUCT_EVENT_PROPERTY.CHECKS_MS
  | typeof PRODUCT_EVENT_PROPERTY.CONVERSATION_MS
  | typeof PRODUCT_EVENT_PROPERTY.LAG_MS
  | typeof PRODUCT_EVENT_PROPERTY.LONGEST_LAG_MS
  | typeof PRODUCT_EVENT_PROPERTY.KEYS
  | typeof PRODUCT_EVENT_PROPERTY.MENU_MS
  | typeof PRODUCT_EVENT_PROPERTY.HAD_QUERY
>;

const PRODUCT_EVENT_PROPERTY_VALUES = {
  [PRODUCT_EVENT_PROPERTY.ACCOUNT_ACTION]: Object.values(PRODUCT_ACCOUNT_ACTION),
  [PRODUCT_EVENT_PROPERTY.UPDATE_ACTION]: Object.values(PRODUCT_UPDATE_ACTION),
  [PRODUCT_EVENT_PROPERTY.UPDATE_FAILURE]: Object.values(PRODUCT_UPDATE_FAILURE),
  [PRODUCT_EVENT_PROPERTY.PANEL_TAB]: Object.values(PRODUCT_PANEL_TAB),
  [PRODUCT_EVENT_PROPERTY.SETTINGS_VIEW]: Object.values(PRODUCT_SETTINGS_VIEW),
  [PRODUCT_EVENT_PROPERTY.SEARCH_SURFACE]: Object.values(PRODUCT_SEARCH_SURFACE),
  [PRODUCT_EVENT_PROPERTY.SURFACE]: Object.values(PRODUCT_SURFACE),
  [PRODUCT_EVENT_PROPERTY.LAYOUT]: Object.values(PRODUCT_LAYOUT),
  [PRODUCT_EVENT_PROPERTY.PERMISSION_RESULT]: Object.values(PRODUCT_PERMISSION_RESULT),
  [PRODUCT_EVENT_PROPERTY.SETTING_ID]: Object.values(APP_SETTING_ID),
  [PRODUCT_EVENT_PROPERTY.SETTING_VALUE]: Object.values(PRODUCT_SETTING_VALUE),
  [PRODUCT_EVENT_PROPERTY.EXPERIMENT]: [...Object.values(PRODUCT_EXPERIMENT), ...SYNC_SWITCHES],
  [PRODUCT_EVENT_PROPERTY.MIRROR_STEP]: Object.values(MIRROR_STEP),
  [PRODUCT_EVENT_PROPERTY.MIRROR_FAILURE]: Object.values(MIRROR_FAILURE),
  [PRODUCT_EVENT_PROPERTY.REPLY_KIND]: Object.values(PRODUCT_REPLY_KIND),
  [PRODUCT_EVENT_PROPERTY.STANDING_FIELD]: Object.values(PRODUCT_STANDING_FIELD),
  [PRODUCT_EVENT_PROPERTY.FIRST_ROWS]: Object.values(PRODUCT_FIRST_ROWS),
  [PRODUCT_EVENT_PROPERTY.KEPT_STORE]: Object.values(PRODUCT_KEPT_STORE),
  [PRODUCT_EVENT_PROPERTY.LANDING]: Object.values(PRODUCT_LANDING),
  [PRODUCT_EVENT_PROPERTY.BUILD_LAUNCH]: Object.values(PRODUCT_BUILD_LAUNCH),
  [PRODUCT_EVENT_PROPERTY.READY_AFTER]: Object.values(PRODUCT_READY_AFTER),
  [PRODUCT_EVENT_PROPERTY.LAUNCHED_IN]: Object.values(PRODUCT_LAUNCHED_IN),
  [PRODUCT_EVENT_PROPERTY.INBOX_READ]: Object.values(PRODUCT_READ_STATE),
  [PRODUCT_EVENT_PROPERTY.TASKS_READ]: Object.values(PRODUCT_READ_STATE),
  [PRODUCT_EVENT_PROPERTY.WORKSPACES_READ]: Object.values(PRODUCT_READ_STATE),
  [PRODUCT_EVENT_PROPERTY.ROW_KIND]: Object.values(PRODUCT_ROW_KIND),
  [PRODUCT_EVENT_PROPERTY.OPEN_ORDER]: Object.values(PRODUCT_OPEN_ORDER),
  [PRODUCT_EVENT_PROPERTY.PAGE_DATA]: Object.values(PRODUCT_PAGE_DATA),
  [PRODUCT_EVENT_PROPERTY.TRANSCRIPT]: Object.values(PRODUCT_PAGE_DATA),
  [PRODUCT_EVENT_PROPERTY.PAGE_VERSION]: Object.values(PRODUCT_PAGE_VERSION),
  [PRODUCT_EVENT_PROPERTY.PICTURE_FROM]: Object.values(PRODUCT_PICTURE_FROM),
  [PRODUCT_EVENT_PROPERTY.PICTURE_KIND]: Object.values(PRODUCT_PICTURE_KIND),
  [PRODUCT_EVENT_PROPERTY.PICTURE_BYTES]: Object.values(PRODUCT_PICTURE_BYTES),
  [PRODUCT_EVENT_PROPERTY.LOAD_WINDOW]: Object.values(PRODUCT_LOAD_WINDOW),
  [PRODUCT_EVENT_PROPERTY.KIND]: Object.values(PRODUCT_ATTACHMENT_KIND),
  [PRODUCT_EVENT_PROPERTY.SIZE_BUCKET]: Object.values(PRODUCT_ATTACHMENT_SIZE),
  [PRODUCT_EVENT_PROPERTY.HEADING_FROM]: Object.values(PRODUCT_HEADING_FROM),
  [PRODUCT_EVENT_PROPERTY.OPENED_FROM]: Object.values(PRODUCT_OPENED_FROM),
  [PRODUCT_EVENT_PROPERTY.KEY_SURFACE]: Object.values(PRODUCT_KEY_SURFACE),
  [PRODUCT_EVENT_PROPERTY.FILE_PROTECTION]: Object.values(PRODUCT_FILE_PROTECTION),
  [PRODUCT_EVENT_PROPERTY.PROTECTED_DATA]: Object.values(PRODUCT_PROTECTED_DATA),
  [PRODUCT_EVENT_PROPERTY.KEPT_OPENED]: Object.values(PRODUCT_KEPT_OPENED),
  [PRODUCT_EVENT_PROPERTY.SETUP_STEP]: Object.values(PRODUCT_SETUP_STEP),
  [PRODUCT_EVENT_PROPERTY.SETUP_OUTCOME]: Object.values(PRODUCT_SETUP_OUTCOME),
  [PRODUCT_EVENT_PROPERTY.SETUP_AUDIENCE]: Object.values(PRODUCT_SETUP_AUDIENCE),
  [PRODUCT_EVENT_PROPERTY.SETUP_WAY]: Object.values(PRODUCT_SETUP_WAY),
  [PRODUCT_EVENT_PROPERTY.PALETTE_KIND]: Object.values(PRODUCT_PALETTE_KIND),
  [PRODUCT_EVENT_PROPERTY.PALETTE_FILTER]: Object.values(PRODUCT_PALETTE_FILTER),
  [PRODUCT_EVENT_PROPERTY.MENTION_KIND]: Object.values(PRODUCT_MENTION_KIND),
  [PRODUCT_EVENT_PROPERTY.MENTION_SOURCE]: Object.values(PRODUCT_MENTION_SOURCE),
  [PRODUCT_EVENT_PROPERTY.PROVIDER]: Object.values(PROVIDER_KEY_PROVIDER),
  [PRODUCT_EVENT_PROPERTY.CREDENTIAL_KIND]: Object.values(CREDENTIAL_SAVE_KIND),
  [PRODUCT_EVENT_PROPERTY.REJECTION_STAGE]: Object.values(KEY_REJECTION_STAGE),
  [PRODUCT_EVENT_PROPERTY.REJECTION_REASON]: Object.values(PASTED_KEY_REJECTION),
  [PRODUCT_EVENT_PROPERTY.TIP]: Object.values(PRODUCT_TIP),
  [PRODUCT_EVENT_PROPERTY.TIP_OUTCOME]: Object.values(PRODUCT_TIP_OUTCOME),
  [PRODUCT_EVENT_PROPERTY.SHARE_SURFACE]: Object.values(PRODUCT_SHARE_SURFACE),
  [PRODUCT_EVENT_PROPERTY.SHARE_STOPPED_BY]: Object.values(PRODUCT_SHARE_STOPPED_BY),
} as const satisfies Record<EnumeratedProductEventProperty, readonly string[]>;

const PRODUCT_EVENT_PROPERTIES = {
  [PRODUCT_EVENT.APP_LAUNCH]: [PRODUCT_EVENT_PROPERTY.APP_VERSION],
  [PRODUCT_EVENT.APP_DAY_ACTIVE]: [PRODUCT_EVENT_PROPERTY.APP_VERSION],
  [PRODUCT_EVENT.ACCOUNT_SIGN_IN]: [],
  [PRODUCT_EVENT.ACCOUNT_ACTION]: [PRODUCT_EVENT_PROPERTY.ACCOUNT_ACTION],
  [PRODUCT_EVENT.PANEL_TAB_CHANGE]: [PRODUCT_EVENT_PROPERTY.PANEL_TAB],
  [PRODUCT_EVENT.SETTINGS_VIEW_OPEN]: [PRODUCT_EVENT_PROPERTY.SETTINGS_VIEW],
  [PRODUCT_EVENT.SETTINGS_RESET]: [],
  [PRODUCT_EVENT.SEARCH_OPEN]: [PRODUCT_EVENT_PROPERTY.SEARCH_SURFACE],
  [PRODUCT_EVENT.SURFACE_OPEN]: [PRODUCT_EVENT_PROPERTY.SURFACE, PRODUCT_EVENT_PROPERTY.LAYOUT],
  [PRODUCT_EVENT.UPDATE_ACTION]: [PRODUCT_EVENT_PROPERTY.UPDATE_ACTION],
  [PRODUCT_EVENT.UPDATE_FAIL]: [
    PRODUCT_EVENT_PROPERTY.UPDATE_FAILURE,
    PRODUCT_EVENT_PROPERTY.APP_VERSION,
  ],
  [PRODUCT_EVENT.FEEDBACK_SEND]: [PRODUCT_EVENT_PROPERTY.IMAGE_COUNT],
  [PRODUCT_EVENT.VOICE_PERMISSION]: [PRODUCT_EVENT_PROPERTY.PERMISSION_RESULT],
  [PRODUCT_EVENT.SETTING_UPDATE]: [
    PRODUCT_EVENT_PROPERTY.SETTING_ID,
    PRODUCT_EVENT_PROPERTY.SETTING_VALUE,
  ],
  [PRODUCT_EVENT.EXPERIMENT_TOGGLE]: [
    PRODUCT_EVENT_PROPERTY.EXPERIMENT,
    PRODUCT_EVENT_PROPERTY.SETTING_VALUE,
    PRODUCT_EVENT_PROPERTY.EXPERIMENT_SCOPE,
  ],
  [PRODUCT_EVENT.MIRROR_FAIL]: [
    PRODUCT_EVENT_PROPERTY.MIRROR_STEP,
    PRODUCT_EVENT_PROPERTY.MIRROR_FAILURE,
    PRODUCT_EVENT_PROPERTY.ATTEMPT,
    PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS,
  ],
  [PRODUCT_EVENT.MIRROR_READY]: [
    PRODUCT_EVENT_PROPERTY.ATTEMPT,
    PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS,
  ],
  [PRODUCT_EVENT.APP_READY]: [PRODUCT_EVENT_PROPERTY.LAUNCH_SECONDS],
  [PRODUCT_EVENT.APP_NOT_READY]: [
    PRODUCT_EVENT_PROPERTY.READY_AFTER,
    PRODUCT_EVENT_PROPERTY.INBOX_READ,
    PRODUCT_EVENT_PROPERTY.TASKS_READ,
    PRODUCT_EVENT_PROPERTY.WORKSPACES_READ,
  ],
  [PRODUCT_EVENT.ROWS_DROPPED]: [PRODUCT_EVENT_PROPERTY.ROW_KIND, PRODUCT_EVENT_PROPERTY.DROPPED],
  [PRODUCT_EVENT.REPLY_DRAWN]: [PRODUCT_EVENT_PROPERTY.DRAWN_MS, PRODUCT_EVENT_PROPERTY.REPLY_KIND],
  [PRODUCT_EVENT.OPEN_DRAWN]: [
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.START_MS,
    PRODUCT_EVENT_PROPERTY.STAND_MS,
    PRODUCT_EVENT_PROPERTY.OPEN_ORDER,
  ],
  [PRODUCT_EVENT.TAB_DRAWN]: [
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.BUSY_MS,
    PRODUCT_EVENT_PROPERTY.START_MS,
    PRODUCT_EVENT_PROPERTY.STAND_MS,
  ],
  [PRODUCT_EVENT.LAUNCH_LOAD]: [
    PRODUCT_EVENT_PROPERTY.LONG_TASKS,
    PRODUCT_EVENT_PROPERTY.LONG_TASK_MS,
    PRODUCT_EVENT_PROPERTY.COLD_READS,
    PRODUCT_EVENT_PROPERTY.COLD_READ_MS,
    PRODUCT_EVENT_PROPERTY.LOAD_WINDOW,
  ],
  [PRODUCT_EVENT.RESUME_LOAD]: [
    PRODUCT_EVENT_PROPERTY.LONG_TASKS,
    PRODUCT_EVENT_PROPERTY.LONG_TASK_MS,
    PRODUCT_EVENT_PROPERTY.LONGEST_TASK_MS,
    PRODUCT_EVENT_PROPERTY.DELIVERIES,
    PRODUCT_EVENT_PROPERTY.AWAY_SECONDS,
    PRODUCT_EVENT_PROPERTY.LOAD_WINDOW,
  ],
  [PRODUCT_EVENT.PAGE_SHOWN]: [
    PRODUCT_EVENT_PROPERTY.READ_MS,
    PRODUCT_EVENT_PROPERTY.SHOWN_MS,
    PRODUCT_EVENT_PROPERTY.PAGE_VERSION,
    PRODUCT_EVENT_PROPERTY.OPEN_ORDER,
  ],
  [PRODUCT_EVENT.PICTURE_SHOWN]: [
    PRODUCT_EVENT_PROPERTY.READ_MS,
    PRODUCT_EVENT_PROPERTY.PICTURE_FROM,
    PRODUCT_EVENT_PROPERTY.PICTURE_KIND,
  ],
  [PRODUCT_EVENT.STANDING_DRAWN]: [
    PRODUCT_EVENT_PROPERTY.DRAWN_MS,
    PRODUCT_EVENT_PROPERTY.STANDING_FIELD,
  ],
  [PRODUCT_EVENT.ATTACHMENT_TOO_LARGE]: [
    PRODUCT_EVENT_PROPERTY.KIND,
    PRODUCT_EVENT_PROPERTY.SIZE_BUCKET,
  ],
  [PRODUCT_EVENT.PULL_REQUEST_DRAWN]: [PRODUCT_EVENT_PROPERTY.HEADING_FROM],
  [PRODUCT_EVENT.TAP_LAG]: [PRODUCT_EVENT_PROPERTY.LAG_MS],
  [PRODUCT_EVENT.KEY_LAG]: [
    PRODUCT_EVENT_PROPERTY.KEYS,
    PRODUCT_EVENT_PROPERTY.LAG_MS,
    PRODUCT_EVENT_PROPERTY.LONGEST_LAG_MS,
  ],
  [PRODUCT_EVENT.MENU_SHOWN]: [PRODUCT_EVENT_PROPERTY.MENU_MS],
  [PRODUCT_EVENT.KEPT_OPEN]: [
    PRODUCT_EVENT_PROPERTY.FILE_PROTECTION,
    PRODUCT_EVENT_PROPERTY.PROTECTED_DATA,
    PRODUCT_EVENT_PROPERTY.KEPT_OPENED,
  ],
  [PRODUCT_EVENT.KEPT_SIZE]: [PRODUCT_EVENT_PROPERTY.KEPT_MB, PRODUCT_EVENT_PROPERTY.EVICTED_KINDS],
  [PRODUCT_EVENT.SETUP_STEP]: [
    PRODUCT_EVENT_PROPERTY.SETUP_STEP,
    PRODUCT_EVENT_PROPERTY.SETUP_OUTCOME,
    PRODUCT_EVENT_PROPERTY.SETUP_AUDIENCE,
  ],
  [PRODUCT_EVENT.COMMAND_PALETTE_PICK]: [
    PRODUCT_EVENT_PROPERTY.PALETTE_KIND,
    PRODUCT_EVENT_PROPERTY.PALETTE_FILTER,
    PRODUCT_EVENT_PROPERTY.HAD_QUERY,
  ],
  [PRODUCT_EVENT.MENTION_PICKER_PICK]: [
    PRODUCT_EVENT_PROPERTY.MENTION_KIND,
    PRODUCT_EVENT_PROPERTY.MENTION_SOURCE,
    PRODUCT_EVENT_PROPERTY.HAD_QUERY,
  ],
  [PRODUCT_EVENT.PROVIDER_KEY_CLIENT_REJECT]: [
    PRODUCT_EVENT_PROPERTY.PROVIDER,
    PRODUCT_EVENT_PROPERTY.CREDENTIAL_KIND,
    PRODUCT_EVENT_PROPERTY.REJECTION_STAGE,
    PRODUCT_EVENT_PROPERTY.REJECTION_REASON,
  ],
  [PRODUCT_EVENT.TIP_STEP]: [PRODUCT_EVENT_PROPERTY.TIP, PRODUCT_EVENT_PROPERTY.TIP_OUTCOME],
  [PRODUCT_EVENT.CALL_SHARE_START]: [PRODUCT_EVENT_PROPERTY.SHARE_SURFACE],
  [PRODUCT_EVENT.CALL_SHARE_STOP]: [
    PRODUCT_EVENT_PROPERTY.SHARE_STOPPED_BY,
    PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS,
  ],
} as const satisfies { [Name in ProductEventName]: readonly ProductEventProperty[] };

const PRODUCT_EVENT_OPTIONAL_PROPERTIES = {
  [PRODUCT_EVENT.APP_LAUNCH]: [PRODUCT_EVENT_PROPERTY.LAUNCHED_IN],
  [PRODUCT_EVENT.APP_READY]: [
    PRODUCT_EVENT_PROPERTY.STANDING_SECONDS,
    PRODUCT_EVENT_PROPERTY.PROCESS_SECONDS,
    PRODUCT_EVENT_PROPERTY.NATIVE_SECONDS,
    PRODUCT_EVENT_PROPERTY.EVALUATED_SECONDS,
    PRODUCT_EVENT_PROPERTY.COMMITTED_SECONDS,
    PRODUCT_EVENT_PROPERTY.FIRST_FRAME_SECONDS,
    PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASKS,
    PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASK_MS,
    PRODUCT_EVENT_PROPERTY.ROWS_DRAWN_SECONDS,
    PRODUCT_EVENT_PROPERTY.ACCOUNT_SECONDS,
    PRODUCT_EVENT_PROPERTY.LOCAL_SECONDS,
    PRODUCT_EVENT_PROPERTY.STARTED_SECONDS,
    PRODUCT_EVENT_PROPERTY.INBOX_SECONDS,
    PRODUCT_EVENT_PROPERTY.SCREENS_SECONDS,
    PRODUCT_EVENT_PROPERTY.KEPT_SECONDS,
    PRODUCT_EVENT_PROPERTY.KEPT_TOLD_SECONDS,
    PRODUCT_EVENT_PROPERTY.KEPT_ROWS_SECONDS,
    PRODUCT_EVENT_PROPERTY.INBOX_SENT_SECONDS,
    PRODUCT_EVENT_PROPERTY.INBOX_ANSWERED_SECONDS,
    PRODUCT_EVENT_PROPERTY.GATE_ACCESS_SECONDS,
    PRODUCT_EVENT_PROPERTY.GATE_TASKS_SECONDS,
    PRODUCT_EVENT_PROPERTY.GATE_WORKSPACES_SECONDS,
    PRODUCT_EVENT_PROPERTY.GATE_AGENTS_SECONDS,
    PRODUCT_EVENT_PROPERTY.GATE_OPEN_SECONDS,
    PRODUCT_EVENT_PROPERTY.ACTIVE_SECONDS,
    PRODUCT_EVENT_PROPERTY.DELIVERIES,
    PRODUCT_EVENT_PROPERTY.INBOX_THREADS,
    PRODUCT_EVENT_PROPERTY.KEPT_STORE,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.FIRST_ROWS,
    PRODUCT_EVENT_PROPERTY.READY_AFTER,
    PRODUCT_EVENT_PROPERTY.LANDING,
    PRODUCT_EVENT_PROPERTY.BUILD_LAUNCH,
  ],
  [PRODUCT_EVENT.APP_NOT_READY]: [
    PRODUCT_EVENT_PROPERTY.STANDING_SECONDS,
    PRODUCT_EVENT_PROPERTY.NATIVE_SECONDS,
    PRODUCT_EVENT_PROPERTY.EVALUATED_SECONDS,
    PRODUCT_EVENT_PROPERTY.COMMITTED_SECONDS,
    PRODUCT_EVENT_PROPERTY.ACCOUNT_SECONDS,
    PRODUCT_EVENT_PROPERTY.LOCAL_SECONDS,
    PRODUCT_EVENT_PROPERTY.STARTED_SECONDS,
    PRODUCT_EVENT_PROPERTY.SCREENS_SECONDS,
    PRODUCT_EVENT_PROPERTY.KEPT_SECONDS,
    PRODUCT_EVENT_PROPERTY.KEPT_TOLD_SECONDS,
    PRODUCT_EVENT_PROPERTY.KEPT_ROWS_SECONDS,
    PRODUCT_EVENT_PROPERTY.INBOX_SENT_SECONDS,
    PRODUCT_EVENT_PROPERTY.INBOX_ANSWERED_SECONDS,
    PRODUCT_EVENT_PROPERTY.GATE_ACCESS_SECONDS,
    PRODUCT_EVENT_PROPERTY.GATE_TASKS_SECONDS,
    PRODUCT_EVENT_PROPERTY.GATE_WORKSPACES_SECONDS,
    PRODUCT_EVENT_PROPERTY.GATE_AGENTS_SECONDS,
    PRODUCT_EVENT_PROPERTY.GATE_OPEN_SECONDS,
    PRODUCT_EVENT_PROPERTY.INBOX_SECONDS,
    PRODUCT_EVENT_PROPERTY.ACTIVE_SECONDS,
    PRODUCT_EVENT_PROPERTY.DELIVERIES,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.LANDING,
    PRODUCT_EVENT_PROPERTY.BUILD_LAUNCH,
  ],
  [PRODUCT_EVENT.OPEN_DRAWN]: [
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.BUSY_MS,
    PRODUCT_EVENT_PROPERTY.PAGE_DATA,
    PRODUCT_EVENT_PROPERTY.TRANSCRIPT,
    PRODUCT_EVENT_PROPERTY.CHAT_MESSAGES,
    PRODUCT_EVENT_PROPERTY.TRANSCRIPT_MESSAGES,
    PRODUCT_EVENT_PROPERTY.TAP_MS,
    PRODUCT_EVENT_PROPERTY.PRESSES,
    PRODUCT_EVENT_PROPERTY.OPENED_FROM,
  ],
  [PRODUCT_EVENT.TAB_DRAWN]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.LAUNCH_LOAD]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.RESUME_LOAD]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.PAGE_SHOWN]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.PULL_REQUEST_DRAWN]: [
    PRODUCT_EVENT_PROPERTY.PULL_REQUEST_MS,
    PRODUCT_EVENT_PROPERTY.CHECKS_MS,
    PRODUCT_EVENT_PROPERTY.CONVERSATION_MS,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.PICTURE_SHOWN]: [
    PRODUCT_EVENT_PROPERTY.PICTURE_BYTES,
    PRODUCT_EVENT_PROPERTY.SOURCE_MS,
    PRODUCT_EVENT_PROPERTY.DISPLAY_MS,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.TAP_LAG]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.KEY_LAG]: [PRODUCT_EVENT_PROPERTY.APP_BUILD, PRODUCT_EVENT_PROPERTY.KEY_SURFACE],
  [PRODUCT_EVENT.MENU_SHOWN]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.SETUP_STEP]: [PRODUCT_EVENT_PROPERTY.SETUP_WAY],
} as const satisfies { readonly [Name in ProductEventName]?: readonly ProductEventProperty[] };

type OptionalPropertyOf<Name extends ProductEventName> =
  Name extends keyof typeof PRODUCT_EVENT_OPTIONAL_PROPERTIES
    ? (typeof PRODUCT_EVENT_OPTIONAL_PROPERTIES)[Name][number]
    : never;

export type ProductEventPropertiesFor<Name extends ProductEventName> = {
  readonly [Property in (typeof PRODUCT_EVENT_PROPERTIES)[Name][number]]: ProductEventPropertyValue[Property];
} & {
  readonly [Property in OptionalPropertyOf<Name>]?: ProductEventPropertyValue[Property];
};

type ProductEventProperties = {
  readonly [Property in ProductEventProperty]?: ProductEventPropertyValue[Property];
};

export interface ProductEvent {
  name: ProductEventName;
  at: number;
  properties: ProductEventProperties;
}

export type ProductEventBatch = readonly ProductEvent[];

export const productEventsAnswerSchema = Schema.Struct({
  accepted: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

export const PRODUCT_EVENT_BATCH_LIMIT = 50;

export const PRODUCT_EVENT_MAXIMUM_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const RETIRED_PRODUCT_EVENT = {
  PROVIDER_CONNECT: "provider:connect",
  PROVIDER_DISCONNECT: "provider:disconnect",
  CALENDAR_CONNECT: "calendar:connect",
  CALENDAR_DISCONNECT: "calendar:disconnect",
  SESSION_OBSERVE: "session:observe",
  SESSION_ACTION_SEND: "session:action_send",
  PANEL_OPEN: "panel:open",
  INTRODUCTION_COMPLETE: "introduction:complete",
  VOICE_ANNOUNCEMENT_SPEAK: "voice:announcement_speak",
  VOICE_FIRST_ANNOUNCEMENT: "voice:first_announcement",
  CONVERSATION_RATED: "conversation:rated",
  VOICE_CALL_START: "voice:call_start",
  VOICE_EXCHANGE: "voice:exchange",
} as const;

const RETIRED_PRODUCT_EVENT_NAMES: ReadonlySet<string> = new Set(
  Object.values(RETIRED_PRODUCT_EVENT),
);

function isRetiredProductEvent(value: UnparsedWireValue): boolean {
  return isRecord(value) && isWireString(value.name) && RETIRED_PRODUCT_EVENT_NAMES.has(value.name);
}

type PropertyReader = {
  [Property in ProductEventProperty]: (
    value: UnparsedWireValue,
  ) => ProductEventPropertyValue[Property] | undefined;
};

function memberReader(values: readonly string[]): (value: UnparsedWireValue) => string | undefined {
  const members: ReadonlySet<string> = new Set(values);

  return (value: UnparsedWireValue) =>
    isWireString(value) && members.has(value) ? value : undefined;
}

const isProductSessionCountBucket = Schema.is(
  Schema.Literals(Object.values(PRODUCT_SESSION_COUNT_BUCKET)),
);

const isProductExperimentScope = Schema.is(
  Schema.Literals(Object.values(PRODUCT_EXPERIMENT_SCOPE)),
);

function experimentScopeReader(value: UnparsedWireValue): ProductExperimentScope | undefined {
  if (value === undefined) return PRODUCT_EXPERIMENT_SCOPE.ACCOUNT;

  return isProductExperimentScope(value) ? value : undefined;
}

const isProductElapsedSeconds = Schema.is(Schema.Literals(Object.values(PRODUCT_ELAPSED_SECONDS)));

function elapsedReader(value: UnparsedWireValue): ProductElapsedSeconds | undefined {
  return isProductElapsedSeconds(value) ? value : undefined;
}

const isProductLaunchSeconds = Schema.is(Schema.Literals(Object.values(PRODUCT_LAUNCH_SECONDS)));

function launchReader(value: UnparsedWireValue): ProductLaunchSeconds | undefined {
  return isProductLaunchSeconds(value) ? value : undefined;
}

const isProductDrawnMilliseconds = Schema.is(Schema.Literals(Object.values(PRODUCT_DRAWN_MS)));

function drawnReader(value: UnparsedWireValue): ProductDrawnMilliseconds | undefined {
  return isProductDrawnMilliseconds(value) ? value : undefined;
}

const isProductOpenMilliseconds = Schema.is(Schema.Literals(Object.values(PRODUCT_OPEN_MS)));

function openReader(value: UnparsedWireValue): ProductOpenMilliseconds | undefined {
  return isProductOpenMilliseconds(value) ? value : undefined;
}

const isProductThreadCount = Schema.is(Schema.Literals(Object.values(PRODUCT_THREAD_COUNT)));

const isProductKeptMegabytes = Schema.is(Schema.Literals(Object.values(PRODUCT_KEPT_MEGABYTES)));

function keptMegabytesReader(value: UnparsedWireValue): ProductKeptMegabytes | undefined {
  return isProductKeptMegabytes(value) ? value : undefined;
}

function threadCountReader(value: UnparsedWireValue): ProductThreadCount | undefined {
  return isProductThreadCount(value) ? value : undefined;
}

const isProductLoadCount = Schema.is(Schema.Literals(Object.values(PRODUCT_LOAD_COUNT)));

function loadCountReader(value: UnparsedWireValue): ProductLoadCount | undefined {
  return isProductLoadCount(value) ? value : undefined;
}

const isProductLoadMilliseconds = Schema.is(Schema.Literals(Object.values(PRODUCT_LOAD_MS)));

function loadMillisecondsReader(value: UnparsedWireValue): ProductLoadMilliseconds | undefined {
  return isProductLoadMilliseconds(value) ? value : undefined;
}

const isProductLagMilliseconds = Schema.is(Schema.Literals(Object.values(PRODUCT_LAG_MS)));

function lagReader(value: UnparsedWireValue): ProductLagMilliseconds | undefined {
  return isProductLagMilliseconds(value) ? value : undefined;
}

const BUILD_NUMBER_PATTERN = /^[1-9][0-9]{0,5}$/;

function buildNumberReader(value: UnparsedWireValue): string | undefined {
  return isWireString(value) && BUILD_NUMBER_PATTERN.test(value) ? value : undefined;
}

function bucketReader(value: UnparsedWireValue): ProductSessionCountBucket | undefined {
  return isProductSessionCountBucket(value) ? value : undefined;
}

const isWireBoolean = Schema.is(Schema.Boolean);

function booleanReader(value: UnparsedWireValue): boolean | undefined {
  return isWireBoolean(value) ? value : undefined;
}

const DEPLOYMENT_COMMIT_PATTERN = /^[0-9a-f]{40}$/;

function isProductBuildVersion(value: string): boolean {
  return readHostVersion(value) !== undefined || DEPLOYMENT_COMMIT_PATTERN.test(value);
}

const PRODUCT_EVENT_PROPERTY_READER: PropertyReader = {
  // SAFETY: the source is keyed by exactly the enumerable properties, and each
  // reader answers a member of the set filed under the key it lands on, which
  // is that property's own value type; the cast restores what `Object.entries`
  // and `Object.fromEntries` widen away.
  ...(Object.fromEntries(
    Object.entries(PRODUCT_EVENT_PROPERTY_VALUES).map(([property, values]) => [
      property,
      memberReader(values),
    ]),
  ) as Pick<PropertyReader, EnumeratedProductEventProperty>),
  [PRODUCT_EVENT_PROPERTY.APP_VERSION]: (value) =>
    isWireString(value) && isProductBuildVersion(value.trim()) ? value.trim() : undefined,
  [PRODUCT_EVENT_PROPERTY.IMAGE_COUNT]: bucketReader,
  [PRODUCT_EVENT_PROPERTY.ATTEMPT]: bucketReader,
  [PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS]: elapsedReader,
  [PRODUCT_EVENT_PROPERTY.LAUNCH_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.DRAWN_MS]: drawnReader,
  [PRODUCT_EVENT_PROPERTY.START_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.STAND_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.BUSY_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.READ_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.SHOWN_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.SOURCE_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.DISPLAY_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.STANDING_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.PROCESS_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.EVALUATED_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.NATIVE_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.COMMITTED_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.FIRST_FRAME_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASKS]: loadCountReader,
  [PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASK_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.ROWS_DRAWN_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.ACCOUNT_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.LOCAL_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.STARTED_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.INBOX_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.SCREENS_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.KEPT_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.KEPT_TOLD_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.KEPT_ROWS_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.INBOX_SENT_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.INBOX_ANSWERED_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.GATE_ACCESS_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.GATE_TASKS_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.GATE_WORKSPACES_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.GATE_AGENTS_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.GATE_OPEN_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.ACTIVE_SECONDS]: launchReader,
  [PRODUCT_EVENT_PROPERTY.DELIVERIES]: bucketReader,
  [PRODUCT_EVENT_PROPERTY.INBOX_THREADS]: threadCountReader,
  [PRODUCT_EVENT_PROPERTY.DROPPED]: bucketReader,
  [PRODUCT_EVENT_PROPERTY.KEPT_MB]: keptMegabytesReader,
  [PRODUCT_EVENT_PROPERTY.EVICTED_KINDS]: bucketReader,
  [PRODUCT_EVENT_PROPERTY.APP_BUILD]: buildNumberReader,
  [PRODUCT_EVENT_PROPERTY.LONG_TASKS]: loadCountReader,
  [PRODUCT_EVENT_PROPERTY.LONG_TASK_MS]: loadMillisecondsReader,
  [PRODUCT_EVENT_PROPERTY.COLD_READS]: loadCountReader,
  [PRODUCT_EVENT_PROPERTY.COLD_READ_MS]: loadMillisecondsReader,
  [PRODUCT_EVENT_PROPERTY.TAP_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.PRESSES]: loadCountReader,
  [PRODUCT_EVENT_PROPERTY.CHAT_MESSAGES]: loadCountReader,
  [PRODUCT_EVENT_PROPERTY.TRANSCRIPT_MESSAGES]: loadCountReader,
  [PRODUCT_EVENT_PROPERTY.LONGEST_TASK_MS]: loadMillisecondsReader,
  [PRODUCT_EVENT_PROPERTY.AWAY_SECONDS]: elapsedReader,
  [PRODUCT_EVENT_PROPERTY.PULL_REQUEST_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.CHECKS_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.CONVERSATION_MS]: openReader,
  [PRODUCT_EVENT_PROPERTY.EXPERIMENT_SCOPE]: experimentScopeReader,
  [PRODUCT_EVENT_PROPERTY.LAG_MS]: lagReader,
  [PRODUCT_EVENT_PROPERTY.LONGEST_LAG_MS]: lagReader,
  [PRODUCT_EVENT_PROPERTY.KEYS]: loadCountReader,
  [PRODUCT_EVENT_PROPERTY.MENU_MS]: lagReader,
  [PRODUCT_EVENT_PROPERTY.HAD_QUERY]: booleanReader,
};

function hasOptionalProperties(
  name: ProductEventName,
): name is keyof typeof PRODUCT_EVENT_OPTIONAL_PROPERTIES {
  return Object.hasOwn(PRODUCT_EVENT_OPTIONAL_PROPERTIES, name);
}

function optionalPropertiesOf(name: ProductEventName): readonly ProductEventProperty[] {
  return hasOptionalProperties(name) ? PRODUCT_EVENT_OPTIONAL_PROPERTIES[name] : [];
}

const readsProductEventName = Schema.is(ProductEventNameSchema);

function isProductEventName(value: UnparsedWireValue): value is ProductEventName {
  return readsProductEventName(value);
}

export function productEventFromWire(value: UnparsedWireValue): ProductEvent | undefined {
  if (!isRecord(value) || !isProductEventName(value.name)) return undefined;
  const at = value.at;

  if (!isWireNumber(at) || !Number.isFinite(at) || at < 0) return undefined;
  const source = isRecord(value.properties) ? value.properties : undefined;
  const allowed: readonly ProductEventProperty[] = PRODUCT_EVENT_PROPERTIES[value.name];
  const properties: Record<string, string | number | boolean> = {};

  for (const property of allowed) {
    const read = PRODUCT_EVENT_PROPERTY_READER[property](source?.[property]);

    if (read === undefined) return undefined;
    properties[property] = read;
  }

  const optional = optionalPropertiesOf(value.name);

  for (const property of optional) {
    if (source?.[property] === undefined) continue;
    const read = PRODUCT_EVENT_PROPERTY_READER[property](source[property]);

    if (read === undefined) return undefined;
    properties[property] = read;
  }

  return { name: value.name, at, properties };
}

export function productEventBatchFromWire(value: UnparsedWireValue): ProductEventBatch | undefined {
  if (!isRecord(value) || !isWireArray(value.events)) return undefined;

  if (value.events.length === 0 || value.events.length > PRODUCT_EVENT_BATCH_LIMIT) {
    return undefined;
  }

  const events: ProductEvent[] = [];

  for (const candidate of value.events) {
    if (isRetiredProductEvent(candidate)) continue;
    const event = productEventFromWire(candidate);

    if (!event) return undefined;
    events.push(event);
  }

  return events;
}

export const PRODUCT_PLATFORM = {
  DESKTOP: "desktop",
  WEB: "web",
  IOS: "ios",
  SERVER: "server",
} as const;

export type ProductPlatform = (typeof PRODUCT_PLATFORM)[keyof typeof PRODUCT_PLATFORM];

export type ProductClientPlatform = Exclude<ProductPlatform, typeof PRODUCT_PLATFORM.SERVER>;

export const PRODUCT_EVENT_BUILD_FIELD = {
  APP_VERSION: PRODUCT_EVENT_PROPERTY.APP_VERSION,
  PACKAGED: "packaged",
  PLATFORM: "platform",
} as const;

const ProductEventBuildSchema = Schema.Struct({
  [PRODUCT_EVENT_BUILD_FIELD.APP_VERSION]: Schema.optionalKey(
    Schema.String.check(
      Schema.makeFilter((value) => value === value.trim() && isProductBuildVersion(value)),
    ),
  ),
  [PRODUCT_EVENT_BUILD_FIELD.PACKAGED]: Schema.optionalKey(Schema.Boolean),
  [PRODUCT_EVENT_BUILD_FIELD.PLATFORM]: Schema.optionalKey(
    Schema.Literals([PRODUCT_PLATFORM.DESKTOP, PRODUCT_PLATFORM.WEB, PRODUCT_PLATFORM.IOS]),
  ),
});

export type ProductEventBuild = typeof ProductEventBuildSchema.Type;

const decodeProductEventBuild = Schema.decodeUnknownOption(ProductEventBuildSchema);

export function productEventBuildFromWire(value: UnparsedWireValue): ProductEventBuild {
  if (!isRecord(value)) return {};

  return Option.getOrElse(decodeProductEventBuild(value.build), () => ({}));
}

export type RecordProductEvent = <Name extends ProductEventName>(
  name: Name,
  properties: ProductEventPropertiesFor<Name>,
) => void;
