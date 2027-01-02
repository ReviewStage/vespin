import {
  DEVICE_ARCH,
  isRecord,
  type UnparsedWireValue,
  type WireRecord,
  wireUuidSchema,
} from "@repo/wire";
import { DEVICE_PLATFORM } from "@repo/wire/agents";
import { APP_PANEL_TAB, APP_SETTING_ID, type AppPanelTab } from "@repo/wire/app-settings";
import { Option, Record, Schema, SchemaGetter } from "effect";
import { ATTACHMENT_REFUSAL_REASON } from "../attachment-bounds.js";
import { AUTH_RENEWAL_OUTCOME, AUTH_RETRY_OUTCOME, FORCED_SIGN_OUT_REASON } from "../auth-watch.js";
import { readHostVersion } from "../host-wire.js";
import type { MentionOfferKind } from "../mention-offer.js";
import { MIRROR_FAILURE, MIRROR_STEP } from "../mirror-steps.js";
import { FACE_KIND_LOST, PICTURE_FAILURE, PICTURE_MEDIA } from "../picture-failure.js";
import { PLAYBACK_KIND, PLAYBACK_PHASE } from "../playback-health.js";
import {
  CREDENTIAL_SAVE_KIND,
  KEY_REJECTION_STAGE,
  PASTED_KEY_REJECTION,
  PROVIDER_KEY_PROVIDER,
} from "../provider-key-wire.js";
import { FAILURE_KIND, FAILURE_SURFACE, SHOWN_FAILURE_CODES } from "../shown-failure.js";
import { SYNC_SWITCHES, type SyncSwitch } from "../sync-families.js";

export const PRODUCT_EVENT = {
  APP_LAUNCH: "app:launch",
  APP_DAY_ACTIVE: "app:day_active",
  ACCOUNT_SIGN_IN: "account:sign_in",
  ACCOUNT_ACTION: "account:action",
  ACCOUNT_RENEWAL: "account:renewal",
  ACCOUNT_RETRY: "account:retry",
  ACCOUNT_FORCED_SIGN_OUT: "account:forced_sign_out",
  PANEL_TAB_CHANGE: "panel:tab_change",
  SETTINGS_VIEW_OPEN: "settings:view_open",
  SETTINGS_RESET: "settings:reset",
  SEARCH_OPEN: "search:open",
  SURFACE_OPEN: "surface:open",
  UPDATE_ACTION: "update:action",
  UPDATE_FAIL: "update:fail",
  UPDATE_GATE_STEP: "update_gate:step",
  FEEDBACK_SEND: "feedback:send",
  VOICE_PERMISSION: "voice:permission",
  NOTIFICATION_PERMISSION_ASK: "notification_permission:ask",
  NOTIFICATION_PERMISSION_CHANGE: "notification_permission:change",
  SETTING_UPDATE: "setting:update",
  EXPERIMENT_TOGGLE: "experiment:toggle",
  MIRROR_FAIL: "mirror:fail",
  MIRROR_READY: "mirror:ready",
  APP_READY: "app:ready",
  APP_NOT_READY: "app:not_ready",
  APP_FOOTPRINT: "app:footprint",
  APP_MEMORY_WARNING: "app:memory_warning",
  APP_ERROR_BOUNDARY: "app:error_boundary",
  APP_ERROR_RETRY: "app:error_retry",
  FAILURE_SHOWN: "failure:shown",
  HOST_PROCESS_LOST: "host:process_lost",
  PANEL_UNRESPONSIVE: "panel:unresponsive",
  ROWS_DROPPED: "rows:dropped",
  REPLY_DRAWN: "reply:drawn",
  OPEN_DRAWN: "open:drawn",
  TAB_DRAWN: "tab:drawn",
  RESUME_LOAD: "resume:load",
  LAUNCH_LOAD: "launch:load",
  STEADY_LOAD: "steady:load",
  PAGE_SHOWN: "page:shown",
  PICTURE_SHOWN: "picture:shown",
  PICTURE_FAILED: "picture:failed",
  PLAYBACK_READY: "playback:ready",
  PLAYBACK_END: "playback:end",
  PLAYBACK_FAIL: "playback:fail",
  STANDING_DRAWN: "standing:drawn",
  ATTACHMENT_TOO_LARGE: "attachment:too_large",
  ATTACHMENT_COMPRESS: "attachment:compress",
  ATTACHMENT_UPLOAD: "attachment:upload",
  ATTACHMENT_REFUSE: "attachment:refuse",
  PULL_REQUEST_DRAWN: "pull_request:drawn",
  TAP_LAG: "tap:lag",
  TAP_PAINT: "tap:paint",
  TAP_REPEAT: "tap:repeat",
  KEY_LAG: "key:lag",
  SCROLL_HITCH: "scroll:hitch",
  MENU_SHOWN: "menu:shown",
  KEYBOARD_SHOWN: "keyboard:shown",
  KEPT_OPEN: "kept:open",
  KEPT_SIZE: "kept:size",
  CLIENT_SWITCH_HELD: "client_switch:held",
  SYNC_DISCONNECT: "sync:disconnect",
  SYNC_RECONNECT: "sync:reconnect",
  SYNC_CATCHUP_FALLBACK: "sync:catchup_fallback",
  SETUP_STEP: "setup:step",
  COMMAND_PALETTE_PICK: "command_palette:pick",
  MENTION_PICKER_PICK: "mention_picker:pick",
  PROVIDER_KEY_CLIENT_REJECT: "provider_key:client_reject",
  TIP_STEP: "tip:step",
  CALL_SHARE_START: "call:share_start",
  PUSH_OPEN: "push:open",
  OPEN_DROPPED: "open:dropped",
  NAVIGATION_PUSH_DROPPED: "navigation:push_dropped",
  PUSH_DEVICE_STEP: "push_device:step",
  PUSH_SERVICE_RUN: "push_service:run",
  DICTATION_END: "dictation:end",
  OTA_STEP: "ota:step",
  SEND_RESULT: "send:result",
  JOURNEY_END: "journey:end",
  SWITCH_END: "switch:end",
  NETWORK_TRANSITION: "network:transition",
  SCREEN_TRANSITION: "screen:transition",
  WRITE_OFFLINE_REFUSED: "write:offline_refused",
} as const;

export type ProductEventName = (typeof PRODUCT_EVENT)[keyof typeof PRODUCT_EVENT];

export const PRODUCT_SURFACE_EVENT = {
  PANEL_TAB_CHANGE: PRODUCT_EVENT.PANEL_TAB_CHANGE,
  SETTINGS_VIEW_OPEN: PRODUCT_EVENT.SETTINGS_VIEW_OPEN,
  SEARCH_OPEN: PRODUCT_EVENT.SEARCH_OPEN,
  SURFACE_OPEN: PRODUCT_EVENT.SURFACE_OPEN,
  APP_READY: PRODUCT_EVENT.APP_READY,
  APP_NOT_READY: PRODUCT_EVENT.APP_NOT_READY,
  APP_FOOTPRINT: PRODUCT_EVENT.APP_FOOTPRINT,
  APP_ERROR_BOUNDARY: PRODUCT_EVENT.APP_ERROR_BOUNDARY,
  REPLY_DRAWN: PRODUCT_EVENT.REPLY_DRAWN,
  OPEN_DRAWN: PRODUCT_EVENT.OPEN_DRAWN,
  TAB_DRAWN: PRODUCT_EVENT.TAB_DRAWN,
  RESUME_LOAD: PRODUCT_EVENT.RESUME_LOAD,
  LAUNCH_LOAD: PRODUCT_EVENT.LAUNCH_LOAD,
  STEADY_LOAD: PRODUCT_EVENT.STEADY_LOAD,
  PAGE_SHOWN: PRODUCT_EVENT.PAGE_SHOWN,
  PICTURE_SHOWN: PRODUCT_EVENT.PICTURE_SHOWN,
  PICTURE_FAILED: PRODUCT_EVENT.PICTURE_FAILED,
  PLAYBACK_READY: PRODUCT_EVENT.PLAYBACK_READY,
  PLAYBACK_END: PRODUCT_EVENT.PLAYBACK_END,
  PLAYBACK_FAIL: PRODUCT_EVENT.PLAYBACK_FAIL,
  STANDING_DRAWN: PRODUCT_EVENT.STANDING_DRAWN,
  ATTACHMENT_TOO_LARGE: PRODUCT_EVENT.ATTACHMENT_TOO_LARGE,
  PULL_REQUEST_DRAWN: PRODUCT_EVENT.PULL_REQUEST_DRAWN,
  TAP_LAG: PRODUCT_EVENT.TAP_LAG,
  TAP_PAINT: PRODUCT_EVENT.TAP_PAINT,
  TAP_REPEAT: PRODUCT_EVENT.TAP_REPEAT,
  KEY_LAG: PRODUCT_EVENT.KEY_LAG,
  SCROLL_HITCH: PRODUCT_EVENT.SCROLL_HITCH,
  MENU_SHOWN: PRODUCT_EVENT.MENU_SHOWN,
  KEYBOARD_SHOWN: PRODUCT_EVENT.KEYBOARD_SHOWN,
  KEPT_OPEN: PRODUCT_EVENT.KEPT_OPEN,
  SETUP_STEP: PRODUCT_EVENT.SETUP_STEP,
  COMMAND_PALETTE_PICK: PRODUCT_EVENT.COMMAND_PALETTE_PICK,
  MENTION_PICKER_PICK: PRODUCT_EVENT.MENTION_PICKER_PICK,
  PROVIDER_KEY_CLIENT_REJECT: PRODUCT_EVENT.PROVIDER_KEY_CLIENT_REJECT,
  TIP_STEP: PRODUCT_EVENT.TIP_STEP,
  CALL_SHARE_START: PRODUCT_EVENT.CALL_SHARE_START,
  PUSH_OPEN: PRODUCT_EVENT.PUSH_OPEN,
  NAVIGATION_PUSH_DROPPED: PRODUCT_EVENT.NAVIGATION_PUSH_DROPPED,
  PUSH_SERVICE_RUN: PRODUCT_EVENT.PUSH_SERVICE_RUN,
  OTA_STEP: PRODUCT_EVENT.OTA_STEP,
  SEND_RESULT: PRODUCT_EVENT.SEND_RESULT,
  SWITCH_END: PRODUCT_EVENT.SWITCH_END,
  SCREEN_TRANSITION: PRODUCT_EVENT.SCREEN_TRANSITION,
  UPDATE_GATE_STEP: PRODUCT_EVENT.UPDATE_GATE_STEP,
} as const;

export type ProductSurfaceEventName =
  (typeof PRODUCT_SURFACE_EVENT)[keyof typeof PRODUCT_SURFACE_EVENT];

export const PRODUCT_EVENT_PROPERTY = {
  APP_VERSION: "app_version",
  IMAGE_COUNT: "image_count",
  ACCOUNT_ACTION: "account_action",
  RENEWAL_OUTCOME: "renewal_outcome",
  RENEWAL_SECONDS: "renewal_seconds",
  RETRY_OUTCOME: "retry_outcome",
  FORCED_SIGN_OUT_REASON: "forced_sign_out_reason",
  UPDATE_ACTION: "update_action",
  UPDATE_FAILURE: "update_failure",
  UPDATE_GATE_STEP: "update_gate_step",
  PANEL_TAB: "panel_tab",
  SETTINGS_VIEW: "settings_view",
  SEARCH_SURFACE: "search_surface",
  SURFACE: "surface",
  LAYOUT: "layout",
  PERMISSION_RESULT: "permission_result",
  PERMISSION_FROM: "permission_from",
  PERMISSION_TO: "permission_to",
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
  DATABASE_MB: "database_mb",
  WAL_KB: "wal_kb",
  SHM_KB: "shm_kb",
  CHECKPOINT_MS: "checkpoint_ms",
  CHECKPOINT_OUTCOME: "checkpoint_outcome",
  FOOTPRINT_MB: "footprint_mb",
  EVICTED_KINDS: "evicted_kinds",
  QUEUED_WRITES: "queued_writes",
  OFFLINE_SECONDS: "offline_seconds",
  CATCHUP_FALLBACK_REASON: "catchup_fallback_reason",
  ROW_KIND: "row_kind",
  DROPPED: "dropped",
  APP_BUILD: "app_build",
  OTA_UPDATE_ID: "ota_update_id",
  UPTIME_SECONDS: "uptime_seconds",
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
  PICTURE_CACHE: "picture_cache",
  PICTURE_KIND: "picture_kind",
  PICTURE_BYTES: "picture_bytes",
  PICTURE_MEDIA: "picture_media",
  PICTURE_FAILURE: "picture_failure",
  PICTURE_RENEWS: "picture_renews",
  PLAYBACK_KIND: "playback_kind",
  PLAYBACK_PHASE: "playback_phase",
  PLAYBACK_FAILURE: "playback_failure",
  BUFFER_MS: "buffer_ms",
  STALLS: "stalls",
  STALL_MS: "stall_ms",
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
  COMPRESS_OUTCOME: "compress_outcome",
  COMPRESS_MS: "compress_ms",
  UPLOAD_OUTCOME: "upload_outcome",
  UPLOAD_MS: "upload_ms",
  RETRY_COUNT: "retry_count",
  REFUSAL_REASON: "refusal_reason",
  TAP_MS: "tap_ms",
  PRESSES: "presses",
  CHAT_MESSAGES: "chat_messages",
  TRANSCRIPT_MESSAGES: "transcript_messages",
  LONGEST_TASK_MS: "longest_task_ms",
  LONGEST_AFTER: "longest_after",
  TAP_TASK_MS: "tap_task_ms",
  KEY_TASK_MS: "key_task_ms",
  DELIVERY_TASK_MS: "delivery_task_ms",
  AWAY_SECONDS: "away_seconds",
  RECONNECT_MS: "reconnect_ms",
  FRESH_MS: "fresh_ms",
  PULL_REQUEST_MS: "pull_request_ms",
  CHECKS_MS: "checks_ms",
  CONVERSATION_MS: "conversation_ms",
  HEADING_FROM: "heading_from",
  OPENED_FROM: "opened_from",
  LAG_MS: "lag_ms",
  PAINT_MS: "paint_ms",
  TAPS: "taps",
  SCREEN: "screen",
  CONTROL: "control",
  LONGEST_LAG_MS: "longest_lag_ms",
  KEYS: "keys",
  KEY_SURFACE: "key_surface",
  SCROLL_LIST: "scroll_list",
  HITCH_MS_PER_SECOND: "hitch_ms_per_second",
  SLOW_FRAME_PERCENT: "slow_frame_percent",
  LONGEST_HITCH_MS: "longest_hitch_ms",
  FRAMES: "frames",
  SCROLL_MS: "scroll_ms",
  MENU_MS: "menu_ms",
  KEYBOARD_MS: "keyboard_ms",
  FILE_PROTECTION: "file_protection",
  PROTECTED_DATA: "protected_data",
  KEPT_OPENED: "kept_opened",
  FAILURE_REASON: "failure_reason",
  FALLBACK: "fallback",
  SETUP_STEP: "setup_step",
  SETUP_OUTCOME: "setup_outcome",
  SETUP_AUDIENCE: "setup_audience",
  SETUP_WAY: "setup_way",
  PALETTE_KIND: "palette_kind",
  PALETTE_FILTER: "palette_filter",
  MENTION_KIND: "mention_kind",
  MENTION_SOURCE: "mention_source",
  HAD_QUERY: "had_query",
  RECOVERED: "recovered",
  FAILURE_SURFACE: "failure_surface",
  FAILURE_KIND: "failure_kind",
  FAILURE_CODE: "failure_code",
  PROVIDER: "provider",
  CREDENTIAL_KIND: "credential_kind",
  REJECTION_STAGE: "rejection_stage",
  REJECTION_REASON: "rejection_reason",
  TIP: "tip",
  TIP_OUTCOME: "tip_outcome",
  PUSH_KIND: "push_kind",
  DROP_SOURCE: "drop_source",
  DROP_REASON: "drop_reason",
  PUSH_LAUNCH: "push_launch",
  PUSH_ACTION: "push_action",
  PUSH_READY_MS: "push_ready_ms",
  PUSH_STEP: "push_step",
  PUSH_OUTCOME: "push_outcome",
  PUSH_STEP_MS: "push_step_ms",
  PUSHES_RECEIVED: "pushes_received",
  PUSHES_EXPIRED: "pushes_expired",
  DICTATION_OUTCOME: "dictation_outcome",
  TRANSCRIBE_MS: "transcribe_ms",
  OTA_STEP: "ota_step",
  OTA_OUTCOME: "ota_outcome",
  OTA_STEP_MS: "ota_step_ms",
  OTA_EMERGENCY_REASON: "ota_emergency_reason",
  SEND_KIND: "send_kind",
  SEND_OUTCOME: "send_outcome",
  SEND_MS: "send_ms",
  JOURNEY: "journey",
  JOURNEY_OUTCOME: "journey_outcome",
  JOURNEY_MS: "journey_ms",
  SWITCH_KIND: "switch_kind",
  SWITCH_OUTCOME: "switch_outcome",
  SWITCH_MS: "switch_ms",
  NETWORK_TRANSITION: "network_transition",
  NETWORK_FROM: "network_from",
  NETWORK_TO: "network_to",
  ONLINE_RECONNECT_MS: "online_reconnect_ms",
  TRANSITION_KIND: "transition_kind",
  TRANSITION_OUTCOME: "transition_outcome",
  TRANSITION_MS: "transition_ms",
  NETWORK_TYPE: "network_type",
  INTERNET_REACHABLE: "internet_reachable",
  REFUSED_WRITES: "refused_writes",
  SEND_PHASE: "send_phase",
} as const;

type ProductEventProperty = (typeof PRODUCT_EVENT_PROPERTY)[keyof typeof PRODUCT_EVENT_PROPERTY];

export const PRODUCT_ACCOUNT_ACTION = {
  SIGN_IN_START: "sign_in_start",
  SIGN_IN_CANCEL: "sign_in_cancel",
  SIGN_OUT: "sign_out",
  DELETE: "delete",
} as const;

export const PRODUCT_UPDATE_ACTION = {
  CHECK: "check",
  INSTALL: "install",
  IDLE_INSTALL: "idle_install",
  RELEASE_OPEN: "release_open",
  CHANGELOG_OPEN: "changelog_open",
} as const;

export const PRODUCT_UPDATE_FAILURE = {
  READ_ONLY_VOLUME: "read_only_volume",
  SIGNATURE: "signature",
  DISK_SPACE: "disk_space",
  CHECKSUM: "checksum",
  HTTP: "http",
  NETWORK: "network",
  EXTRACT: "extract",
  INSTALL: "install",
  OTHER: "other",
} as const;

export type ProductUpdateFailure =
  (typeof PRODUCT_UPDATE_FAILURE)[keyof typeof PRODUCT_UPDATE_FAILURE];

export const PRODUCT_UPDATE_GATE_STEP = {
  SHOWN: "shown",
  UPDATE_PRESSED: "update_pressed",
} as const;

export type ProductUpdateGateStep =
  (typeof PRODUCT_UPDATE_GATE_STEP)[keyof typeof PRODUCT_UPDATE_GATE_STEP];

const PRODUCT_PANEL_TAB = {
  TASKS: APP_PANEL_TAB.TASKS,
  SETTINGS: APP_PANEL_TAB.SETTINGS,
} as const satisfies Record<string, AppPanelTab>;

export const PRODUCT_SETTINGS_VIEW = {
  SHORTCUTS: "shortcuts",
  MEMORY: "memory",
  AGENTS: "agents",
  HOSTS: "hosts",
  INTEGRATIONS: "integrations",
  MCP: "mcp",
  SKILLS: "skills",
  WORKSPACE: "workspace",
  ENVIRONMENT: "environment",
  USAGE: "usage",
  BILLING: "billing",
  ACCOUNT: "account",
  PREFERENCES: "preferences",
  GIT: "git",
  THIS_MAC: "this_mac",
  EXPERIMENTAL: "experimental",
  ABOUT: "about",
} as const;

export type ProductSettingsView =
  (typeof PRODUCT_SETTINGS_VIEW)[keyof typeof PRODUCT_SETTINGS_VIEW];

export const PRODUCT_SEARCH_SURFACE = {
  SETTINGS: "settings",
} as const;

export const PRODUCT_SURFACE = {
  HOME: "home",
  TASK: "task",
  VERSION_HISTORY: "version_history",
  INBOX: "inbox",
  TASKS: "tasks",
  THREAD: "thread",
  AGENT: "agent",
  MANAGER: "manager",
  SUBAGENT: "subagent",
  PERSON: "person",
  AUTOMATIONS: "automations",
  BOARD: "board",
  ADMIN: "admin",
  SETTINGS: "settings",
  COMMENTS: "comments",
  PULL_REQUEST: "pull_request",
  FILES: "files",
  TERMINAL: "terminal",
  BROWSER: "browser",
  PAGE: "page",
  SEARCH: "search",
  PANEL: "panel",
  SCREEN: "screen",
  APP: "app",
  HOST: "host",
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

export const PRODUCT_NOTIFICATION_PERMISSION = {
  UNDETERMINED: "undetermined",
  GRANTED: "granted",
  DENIED: "denied",
} as const;

export type ProductNotificationPermission =
  (typeof PRODUCT_NOTIFICATION_PERMISSION)[keyof typeof PRODUCT_NOTIFICATION_PERMISSION];

export const PRODUCT_SETTING_VALUE = {
  ON: "on",
  OFF: "off",
  SET: "set",
  CLEARED: "cleared",
} as const;

export type ProductSettingValue =
  (typeof PRODUCT_SETTING_VALUE)[keyof typeof PRODUCT_SETTING_VALUE];

export const PRODUCT_EXPERIMENT = {
  QUIET_TASK_NUDGES: "quiet-task-nudges",
  INBOX_VIEWS: "inbox-views",
  SUGGESTED_REPLIES: "suggested-replies",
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

function rungOf<const Rung extends number>(
  table: Readonly<Record<string, Rung>>,
  lowest: Rung,
): (measured: number) => Rung {
  const ladder = Object.values(table).sort((left, right) => right - left);

  return (measured) =>
    Number.isFinite(measured) ? (ladder.find((rung) => measured >= rung) ?? lowest) : lowest;
}

const PRODUCT_SESSION_COUNT_BUCKET = {
  NONE: 0,
  ONE: 1,
  FEW: 2,
  SEVERAL: 5,
  MANY: 10,
  CROWD: 25,
} as const;

export const productSessionCountBucket = rungOf(
  PRODUCT_SESSION_COUNT_BUCKET,
  PRODUCT_SESSION_COUNT_BUCKET.NONE,
);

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

const rungElapsedSeconds = rungOf(PRODUCT_ELAPSED_SECONDS, PRODUCT_ELAPSED_SECONDS.NONE);

export const productElapsedSeconds = (milliseconds: number) =>
  rungElapsedSeconds(milliseconds / 1000);

export const PRODUCT_CATCHUP_FALLBACK_REASON = {
  STALLED: "stalled",
  ANSWERED_WHOLE: "answered_whole",
  LIST_REPLACED: "list_replaced",
  UNANSWERED: "unanswered",
  ROWS_REFUSED: "rows_refused",
  BROKEN: "broken",
} as const;

export type ProductCatchupFallbackReason =
  (typeof PRODUCT_CATCHUP_FALLBACK_REASON)[keyof typeof PRODUCT_CATCHUP_FALLBACK_REASON];

const PRODUCT_UPTIME_SECONDS = {
  UNDER_A_MINUTE: 0,
  MINUTE: 60,
  FIVE_MINUTES: 300,
  QUARTER_HOUR: 900,
  HALF_HOUR: 1800,
  HOUR: 3600,
  TWO_HOURS: 7200,
  FOUR_HOURS: 14_400,
  EIGHT_HOURS: 28_800,
  DAY: 86_400,
} as const;

const rungUptimeSeconds = rungOf(PRODUCT_UPTIME_SECONDS, PRODUCT_UPTIME_SECONDS.UNDER_A_MINUTE);

export const productUptimeSeconds = (milliseconds: number) =>
  rungUptimeSeconds(milliseconds / 1000);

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

export const PRODUCT_KEPT_OPENED = {
  OPENED: "opened",
  FAILED: "failed",
} as const;

export type ProductKeptOpened = (typeof PRODUCT_KEPT_OPENED)[keyof typeof PRODUCT_KEPT_OPENED];

export const PRODUCT_KEPT_OPEN_FAILURE = {
  TIMEOUT: "timeout",
  LOCK_HELD: "lock_held",
  CORRUPT: "corrupt",
  QUOTA: "quota",
  OTHER: "other",
} as const;

export type ProductKeptOpenFailure =
  (typeof PRODUCT_KEPT_OPEN_FAILURE)[keyof typeof PRODUCT_KEPT_OPEN_FAILURE];

export const PRODUCT_KEPT_FALLBACK = {
  MEMORY: "memory",
  RESET: "reset",
} as const;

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
  ERRORED: "errored",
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

export const PRODUCT_PUSH_KIND = {
  ASK: "ask",
  POST: "post",
  RUN_FAILED: "run_failed",
  REMINDER: "reminder",
  SETTLED: "settled",
} as const;

export type ProductPushKind = (typeof PRODUCT_PUSH_KIND)[keyof typeof PRODUCT_PUSH_KIND];

export const PRODUCT_DROP_SOURCE = {
  PUSH: "push",
  DEEP_LINK: "deep_link",
} as const;

export type ProductDropSource = (typeof PRODUCT_DROP_SOURCE)[keyof typeof PRODUCT_DROP_SOURCE];

export const PRODUCT_DROP_REASON = {
  UNRECOGNIZED: "unrecognized",
  INVALID: "invalid",
  STALE: "stale",
  FALLBACK: "fallback",
} as const;

export type ProductDropReason = (typeof PRODUCT_DROP_REASON)[keyof typeof PRODUCT_DROP_REASON];

export const PRODUCT_PUSH_LAUNCH = {
  COLD: "cold",
  WARM: "warm",
} as const;

export type ProductPushLaunch = (typeof PRODUCT_PUSH_LAUNCH)[keyof typeof PRODUCT_PUSH_LAUNCH];

export const PRODUCT_PUSH_ACTION = {
  TAP: "tap",
  CHOOSE: "choose",
  REPLY: "reply",
  MARK_DONE: "mark_done",
  REMINDER_SNOOZE_1H: "reminder_snooze_1h",
  REMINDER_DONE: "reminder_done",
} as const;

export type ProductPushAction = (typeof PRODUCT_PUSH_ACTION)[keyof typeof PRODUCT_PUSH_ACTION];

export const PRODUCT_PUSH_STEP = {
  TOKEN_READ: "token_read",
  REGISTER: "register",
  UNREGISTER: "unregister",
} as const;

export type ProductPushStep = (typeof PRODUCT_PUSH_STEP)[keyof typeof PRODUCT_PUSH_STEP];

export const PRODUCT_PUSH_OUTCOME = {
  DONE: "done",
  FAILED: "failed",
} as const;

export const PRODUCT_DICTATION_OUTCOME = {
  WORDS: "words",
  NO_WORDS: "no_words",
  MICROPHONE_DENIED: "microphone_denied",
  MICROPHONE_FAILED: "microphone_failed",
  FAILED: "failed",
} as const;

export type ProductDictationOutcome =
  (typeof PRODUCT_DICTATION_OUTCOME)[keyof typeof PRODUCT_DICTATION_OUTCOME];

export const PRODUCT_OTA_STEP = {
  CHECK: "check",
  DOWNLOAD: "download",
  APPLY: "apply",
} as const;

export const PRODUCT_OTA_OUTCOME = {
  NO_UPDATE: "no_update",
  UPDATE_FOUND: "update_found",
  DONE: "done",
  FAILED: "failed",
} as const;

export const PRODUCT_OTA_EMERGENCY_REASON = {
  INITIALIZATION: "initialization",
  NO_LAUNCHABLE_UPDATE: "no_launchable_update",
  BUNDLE: "bundle",
  MANIFEST: "manifest",
  ASSET: "asset",
  HTTP: "http",
  UNKNOWN: "unknown",
} as const;

export type ProductOtaEmergencyReason =
  (typeof PRODUCT_OTA_EMERGENCY_REASON)[keyof typeof PRODUCT_OTA_EMERGENCY_REASON];

export const PRODUCT_SEND_KIND = {
  AGENT_MESSAGE: "agent_message",
  THREAD_POST: "thread_post",
  INBOX_ANSWER: "inbox_answer",
} as const;

export type ProductSendKind = (typeof PRODUCT_SEND_KIND)[keyof typeof PRODUCT_SEND_KIND];

export const PRODUCT_SEND_PHASE = {
  OPTIMISTIC: "optimistic",
  ACK: "ack",
  RECONCILED: "reconciled",
} as const;

export type ProductSendPhase = (typeof PRODUCT_SEND_PHASE)[keyof typeof PRODUCT_SEND_PHASE];

export const PRODUCT_SEND_OUTCOME = {
  OK: "ok",
  NETWORK: "network",
  TIMEOUT: "timeout",
  REFUSED: "refused",
  OFFLINE_QUEUED: "offline_queued",
} as const;

export type ProductSendOutcome = (typeof PRODUCT_SEND_OUTCOME)[keyof typeof PRODUCT_SEND_OUTCOME];

export const PRODUCT_JOURNEY = {
  ITEM_READ: "item_read",
  ITEM_RESOLVE: "item_resolve",
  TASK_CREATE: "task_create",
} as const;

export type ProductJourney = (typeof PRODUCT_JOURNEY)[keyof typeof PRODUCT_JOURNEY];

export const PRODUCT_SWITCH_KIND = {
  WORKSPACE: "workspace",
  ACCOUNT: "account",
} as const;

export type ProductSwitchKind = (typeof PRODUCT_SWITCH_KIND)[keyof typeof PRODUCT_SWITCH_KIND];

export const PRODUCT_SWITCH_OUTCOME = {
  OK: "ok",
  CANCELED: "canceled",
  FAILED: "failed",
} as const;

export type ProductSwitchOutcome =
  (typeof PRODUCT_SWITCH_OUTCOME)[keyof typeof PRODUCT_SWITCH_OUTCOME];

export const PRODUCT_NETWORK_TYPE = {
  UNKNOWN: "unknown",
  NONE: "none",
  CELLULAR: "cellular",
  WIFI: "wifi",
  BLUETOOTH: "bluetooth",
  ETHERNET: "ethernet",
  WIMAX: "wimax",
  VPN: "vpn",
  OTHER: "other",
} as const;

export type ProductNetworkType = (typeof PRODUCT_NETWORK_TYPE)[keyof typeof PRODUCT_NETWORK_TYPE];

export const PRODUCT_NETWORK_TRANSITION = {
  OFFLINE: "offline",
  ONLINE: "online",
  SWITCH: "switch",
} as const;

export const PRODUCT_TRANSITION_KIND = {
  SHEET_OPEN: "sheet_open",
  SHEET_CLOSE: "sheet_close",
  BACK: "back",
} as const;

export type ProductTransitionKind =
  (typeof PRODUCT_TRANSITION_KIND)[keyof typeof PRODUCT_TRANSITION_KIND];

export const PRODUCT_TRANSITION_OUTCOME = {
  COMPLETED: "completed",
  CANCELED: "canceled",
  STALLED: "stalled",
} as const;

export type ProductTransitionOutcome =
  (typeof PRODUCT_TRANSITION_OUTCOME)[keyof typeof PRODUCT_TRANSITION_OUTCOME];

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

export function productMentionKind(kind: MentionOfferKind): ProductMentionKind {
  return kind === "pull-request" ? PRODUCT_MENTION_KIND.PULL_REQUEST : kind;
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

const rungLaunchSeconds = rungOf(PRODUCT_LAUNCH_SECONDS, PRODUCT_LAUNCH_SECONDS.UNDER_A_FIFTH);

export const productLaunchSeconds = (milliseconds: number) =>
  rungLaunchSeconds(milliseconds / 1000);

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

export const productDrawnMilliseconds = rungOf(PRODUCT_DRAWN_MS, PRODUCT_DRAWN_MS.UNDER_100);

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

export const productOpenMilliseconds = rungOf(PRODUCT_OPEN_MS, PRODUCT_OPEN_MS.UNDER_100);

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

export const productLoadCount = rungOf(PRODUCT_LOAD_COUNT, PRODUCT_LOAD_COUNT.NONE);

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

export const productThreadCount = rungOf(PRODUCT_THREAD_COUNT, PRODUCT_THREAD_COUNT.NONE);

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

const rungKeptMegabytes = rungOf(PRODUCT_KEPT_MEGABYTES, PRODUCT_KEPT_MEGABYTES.NONE);

export const productKeptMegabytes = (bytes: number) => rungKeptMegabytes(bytes / 1_000_000);

const PRODUCT_SIDECAR_KILOBYTES = {
  NONE: 0,
  KB_1: 1,
  KB_32: 32,
  KB_64: 64,
  KB_128: 128,
  KB_256: 256,
  KB_512: 512,
  MB_1: 1024,
  MB_2: 2048,
  MB_4: 4096,
  MB_8: 8192,
  MB_16: 16_384,
  MB_32: 32_768,
  MB_64: 65_536,
  MB_128: 131_072,
  MB_256: 262_144,
  MB_512: 524_288,
} as const;

const rungSidecarKilobytes = rungOf(PRODUCT_SIDECAR_KILOBYTES, PRODUCT_SIDECAR_KILOBYTES.NONE);

export const productSidecarKilobytes = (bytes: number) => rungSidecarKilobytes(bytes / 1024);

const PRODUCT_CHECKPOINT_OUTCOME = {
  COMPLETE: "complete",
  PARTIAL: "partial",
  FAILED: "failed",
} as const;

const PRODUCT_FOOTPRINT_MEGABYTES = {
  UNDER_50: 0,
  MB_50: 50,
  MB_100: 100,
  MB_150: 150,
  MB_200: 200,
  MB_250: 250,
  MB_300: 300,
  MB_400: 400,
  MB_500: 500,
  MB_600: 600,
  MB_800: 800,
  MB_1000: 1000,
  MB_1250: 1250,
  MB_1500: 1500,
  MB_2000: 2000,
  MB_3000: 3000,
} as const;

export const productFootprintMegabytes = rungOf(
  PRODUCT_FOOTPRINT_MEGABYTES,
  PRODUCT_FOOTPRINT_MEGABYTES.UNDER_50,
);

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

export const productLoadMilliseconds = rungOf(PRODUCT_LOAD_MS, PRODUCT_LOAD_MS.UNDER_250);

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

export const productLagMilliseconds = rungOf(PRODUCT_LAG_MS, PRODUCT_LAG_MS.UNDER_4);

const PRODUCT_HITCH_RATE = {
  UNDER_1: 0,
  MS_1: 1,
  MS_2: 2,
  MS_5: 5,
  MS_10: 10,
  MS_20: 20,
  MS_50: 50,
  MS_100: 100,
  MS_200: 200,
  MS_500: 500,
} as const;

export const productHitchRate = rungOf(PRODUCT_HITCH_RATE, PRODUCT_HITCH_RATE.UNDER_1);

const PRODUCT_SLOW_FRAME_PERCENT = {
  UNDER_1: 0,
  PERCENT_1: 1,
  PERCENT_2: 2,
  PERCENT_5: 5,
  PERCENT_10: 10,
  PERCENT_25: 25,
  PERCENT_50: 50,
} as const;

export const productSlowFramePercent = rungOf(
  PRODUCT_SLOW_FRAME_PERCENT,
  PRODUCT_SLOW_FRAME_PERCENT.UNDER_1,
);

const PRODUCT_FRAME_COUNT = {
  UNDER_30: 0,
  FRAMES_30: 30,
  FRAMES_60: 60,
  FRAMES_120: 120,
  FRAMES_300: 300,
  FRAMES_600: 600,
  FRAMES_1200: 1200,
  FRAMES_3000: 3000,
} as const;

export const productFrameCount = rungOf(PRODUCT_FRAME_COUNT, PRODUCT_FRAME_COUNT.UNDER_30);

export const PRODUCT_LOAD_WINDOW = {
  WHOLE: "whole",
  CUT_SHORT: "cut_short",
} as const;

export type ProductLoadWindow = (typeof PRODUCT_LOAD_WINDOW)[keyof typeof PRODUCT_LOAD_WINDOW];

export const PRODUCT_TASK_AFTER = {
  TAP: "tap",
  KEY: "key",
  DELIVERY: "delivery",
  NONE: "none",
} as const;

export type ProductTaskAfter = (typeof PRODUCT_TASK_AFTER)[keyof typeof PRODUCT_TASK_AFTER];

export const PRODUCT_OPEN_ORDER = {
  FIRST: "first",
  LATER: "later",
} as const;

export type ProductOpenOrder = (typeof PRODUCT_OPEN_ORDER)[keyof typeof PRODUCT_OPEN_ORDER];

export const PRODUCT_PAGE_DATA = {
  HELD: "held",
  READ: "read",
} as const;

export const PRODUCT_PAGE_VERSION = {
  NAMED: "named",
  NEWEST: "newest",
} as const;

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

export const PRODUCT_CONTROL = { ...PRODUCT_OPENED_FROM, MENU: "menu" } as const;

export type ProductControl = (typeof PRODUCT_CONTROL)[keyof typeof PRODUCT_CONTROL];

const SCREEN_TEMPLATE_PATTERN =
  /^\/(?:(?:[a-z]+(?:-[a-z]+)*|\[[a-zA-Z]+\])(?:\/(?:[a-z]+(?:-[a-z]+)*|\[[a-zA-Z]+\]))*)?$/;

export function productScreen(template: string): string | undefined {
  return SCREEN_TEMPLATE_PATTERN.test(template) ? template : undefined;
}

export const PRODUCT_KEY_SURFACE = {
  THREAD_REPLY: "thread_reply",
  AGENT: "agent",
  NEW_TASK: "new_task",
  NEW_AGENT: "new_agent",
  INBOX_ASK: "inbox_ask",
} as const;

export type ProductKeySurface = (typeof PRODUCT_KEY_SURFACE)[keyof typeof PRODUCT_KEY_SURFACE];

export const PRODUCT_SCROLL_LIST = {
  ROWS: "rows",
  FEED: "feed",
  THREAD: "thread",
  TRANSCRIPT: "transcript",
} as const;

export type ProductScrollList = (typeof PRODUCT_SCROLL_LIST)[keyof typeof PRODUCT_SCROLL_LIST];

export const PRODUCT_PICTURE_FROM = {
  KEPT: "kept",
  DOWNLOADED: "downloaded",
  READ: "read",
} as const;

export type ProductPictureFrom = (typeof PRODUCT_PICTURE_FROM)[keyof typeof PRODUCT_PICTURE_FROM];

export const PRODUCT_PICTURE_CACHE = {
  NONE: "none",
  DISK: "disk",
  MEMORY: "memory",
} as const;

export type ProductPictureCache =
  (typeof PRODUCT_PICTURE_CACHE)[keyof typeof PRODUCT_PICTURE_CACHE];

export const PRODUCT_PICTURE_KIND = {
  AGENT: "agent",
  INBOX: "inbox",
  DESCRIPTION: "description",
  COMMENT: "comment",
  ...FACE_KIND_LOST,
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

export const PRODUCT_COMPRESS_OUTCOME = {
  DONE: "done",
  FAILED: "failed",
} as const;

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

const sessionCountSchema = Schema.Literals(Object.values(PRODUCT_SESSION_COUNT_BUCKET));

const elapsedSecondsSchema = Schema.Literals(Object.values(PRODUCT_ELAPSED_SECONDS));

const uptimeSecondsSchema = Schema.Literals(Object.values(PRODUCT_UPTIME_SECONDS));

const launchSecondsSchema = Schema.Literals(Object.values(PRODUCT_LAUNCH_SECONDS));

const drawnMillisecondsSchema = Schema.Literals(Object.values(PRODUCT_DRAWN_MS));

const openMillisecondsSchema = Schema.Literals(Object.values(PRODUCT_OPEN_MS));

const threadCountSchema = Schema.Literals(Object.values(PRODUCT_THREAD_COUNT));

const keptMegabytesSchema = Schema.Literals(Object.values(PRODUCT_KEPT_MEGABYTES));

const sidecarKilobytesSchema = Schema.Literals(Object.values(PRODUCT_SIDECAR_KILOBYTES));

const footprintMegabytesSchema = Schema.Literals(Object.values(PRODUCT_FOOTPRINT_MEGABYTES));

const loadCountSchema = Schema.Literals(Object.values(PRODUCT_LOAD_COUNT));

const loadMillisecondsSchema = Schema.Literals(Object.values(PRODUCT_LOAD_MS));

const lagMillisecondsSchema = Schema.Literals(Object.values(PRODUCT_LAG_MS));

const networkTypeSchema = Schema.Literals(Object.values(PRODUCT_NETWORK_TYPE));

const screenSchema = Schema.String.check(Schema.isPattern(SCREEN_TEMPLATE_PATTERN));

const experimentScopeSchema = Schema.Literals(Object.values(PRODUCT_EXPERIMENT_SCOPE));

const BUILD_NUMBER_PATTERN = /^[1-9][0-9]{0,5}$/;

const buildNumberSchema = Schema.String.check(Schema.isPattern(BUILD_NUMBER_PATTERN));

const DEPLOYMENT_COMMIT_PATTERN = /^[0-9a-f]{40}$/;

function isProductBuildVersion(value: string): boolean {
  return readHostVersion(value) !== undefined || DEPLOYMENT_COMMIT_PATTERN.test(value);
}

const buildVersionSchema = Schema.Trim.check(Schema.makeFilter(isProductBuildVersion));

const PRODUCT_EVENT_PROPERTY_SCHEMA = {
  [PRODUCT_EVENT_PROPERTY.APP_VERSION]: buildVersionSchema,
  [PRODUCT_EVENT_PROPERTY.IMAGE_COUNT]: sessionCountSchema,
  [PRODUCT_EVENT_PROPERTY.ACCOUNT_ACTION]: Schema.Literals(Object.values(PRODUCT_ACCOUNT_ACTION)),
  [PRODUCT_EVENT_PROPERTY.RENEWAL_OUTCOME]: Schema.Literals(Object.values(AUTH_RENEWAL_OUTCOME)),
  [PRODUCT_EVENT_PROPERTY.RENEWAL_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.RETRY_OUTCOME]: Schema.Literals(Object.values(AUTH_RETRY_OUTCOME)),
  [PRODUCT_EVENT_PROPERTY.FORCED_SIGN_OUT_REASON]: Schema.Literals(
    Object.values(FORCED_SIGN_OUT_REASON),
  ),
  [PRODUCT_EVENT_PROPERTY.UPDATE_ACTION]: Schema.Literals(Object.values(PRODUCT_UPDATE_ACTION)),
  [PRODUCT_EVENT_PROPERTY.UPDATE_FAILURE]: Schema.Literals(Object.values(PRODUCT_UPDATE_FAILURE)),
  [PRODUCT_EVENT_PROPERTY.UPDATE_GATE_STEP]: Schema.Literals(
    Object.values(PRODUCT_UPDATE_GATE_STEP),
  ),
  [PRODUCT_EVENT_PROPERTY.PANEL_TAB]: Schema.Literals(Object.values(PRODUCT_PANEL_TAB)),
  [PRODUCT_EVENT_PROPERTY.SETTINGS_VIEW]: Schema.Literals(Object.values(PRODUCT_SETTINGS_VIEW)),
  [PRODUCT_EVENT_PROPERTY.SEARCH_SURFACE]: Schema.Literals(Object.values(PRODUCT_SEARCH_SURFACE)),
  [PRODUCT_EVENT_PROPERTY.SURFACE]: Schema.Literals(Object.values(PRODUCT_SURFACE)),
  [PRODUCT_EVENT_PROPERTY.LAYOUT]: Schema.Literals(Object.values(PRODUCT_LAYOUT)),
  [PRODUCT_EVENT_PROPERTY.PERMISSION_RESULT]: Schema.Literals(
    Object.values(PRODUCT_PERMISSION_RESULT),
  ),
  [PRODUCT_EVENT_PROPERTY.PERMISSION_FROM]: Schema.Literals(
    Object.values(PRODUCT_NOTIFICATION_PERMISSION),
  ),
  [PRODUCT_EVENT_PROPERTY.PERMISSION_TO]: Schema.Literals(
    Object.values(PRODUCT_NOTIFICATION_PERMISSION),
  ),
  [PRODUCT_EVENT_PROPERTY.SETTING_ID]: Schema.Literals(Object.values(APP_SETTING_ID)),
  [PRODUCT_EVENT_PROPERTY.SETTING_VALUE]: Schema.Literals(Object.values(PRODUCT_SETTING_VALUE)),
  [PRODUCT_EVENT_PROPERTY.EXPERIMENT]: Schema.Literals([
    ...Object.values(PRODUCT_EXPERIMENT),
    ...SYNC_SWITCHES,
  ]),
  [PRODUCT_EVENT_PROPERTY.EXPERIMENT_SCOPE]: experimentScopeSchema,
  [PRODUCT_EVENT_PROPERTY.MIRROR_STEP]: Schema.Literals(Object.values(MIRROR_STEP)),
  [PRODUCT_EVENT_PROPERTY.MIRROR_FAILURE]: Schema.Literals(Object.values(MIRROR_FAILURE)),
  [PRODUCT_EVENT_PROPERTY.ATTEMPT]: sessionCountSchema,
  [PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS]: elapsedSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.LAUNCH_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.DRAWN_MS]: drawnMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.REPLY_KIND]: Schema.Literals(Object.values(PRODUCT_REPLY_KIND)),
  [PRODUCT_EVENT_PROPERTY.STANDING_FIELD]: Schema.Literals(Object.values(PRODUCT_STANDING_FIELD)),
  [PRODUCT_EVENT_PROPERTY.STANDING_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.PROCESS_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.EVALUATED_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.NATIVE_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.COMMITTED_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.FIRST_FRAME_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASKS]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASK_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.ROWS_DRAWN_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.ACCOUNT_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.LOCAL_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.STARTED_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.INBOX_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.SCREENS_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.KEPT_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.KEPT_TOLD_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.KEPT_ROWS_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.INBOX_SENT_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.INBOX_ANSWERED_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.GATE_ACCESS_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.GATE_TASKS_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.GATE_WORKSPACES_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.GATE_AGENTS_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.GATE_OPEN_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.ACTIVE_SECONDS]: launchSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.DELIVERIES]: sessionCountSchema,
  [PRODUCT_EVENT_PROPERTY.INBOX_THREADS]: threadCountSchema,
  [PRODUCT_EVENT_PROPERTY.KEPT_STORE]: Schema.Literals(Object.values(PRODUCT_KEPT_STORE)),
  [PRODUCT_EVENT_PROPERTY.KEPT_MB]: keptMegabytesSchema,
  [PRODUCT_EVENT_PROPERTY.DATABASE_MB]: keptMegabytesSchema,
  [PRODUCT_EVENT_PROPERTY.WAL_KB]: sidecarKilobytesSchema,
  [PRODUCT_EVENT_PROPERTY.SHM_KB]: sidecarKilobytesSchema,
  [PRODUCT_EVENT_PROPERTY.CHECKPOINT_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.CHECKPOINT_OUTCOME]: Schema.Literals(
    Object.values(PRODUCT_CHECKPOINT_OUTCOME),
  ),
  [PRODUCT_EVENT_PROPERTY.FOOTPRINT_MB]: footprintMegabytesSchema,
  [PRODUCT_EVENT_PROPERTY.EVICTED_KINDS]: sessionCountSchema,
  [PRODUCT_EVENT_PROPERTY.QUEUED_WRITES]: sessionCountSchema,
  [PRODUCT_EVENT_PROPERTY.OFFLINE_SECONDS]: elapsedSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.CATCHUP_FALLBACK_REASON]: Schema.Literals(
    Object.values(PRODUCT_CATCHUP_FALLBACK_REASON),
  ),
  [PRODUCT_EVENT_PROPERTY.ROW_KIND]: Schema.Literals(Object.values(PRODUCT_ROW_KIND)),
  [PRODUCT_EVENT_PROPERTY.DROPPED]: sessionCountSchema,
  [PRODUCT_EVENT_PROPERTY.APP_BUILD]: buildNumberSchema,
  [PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID]: wireUuidSchema,
  [PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS]: uptimeSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.FIRST_ROWS]: Schema.Literals(Object.values(PRODUCT_FIRST_ROWS)),
  [PRODUCT_EVENT_PROPERTY.LANDING]: Schema.Literals(Object.values(PRODUCT_LANDING)),
  [PRODUCT_EVENT_PROPERTY.BUILD_LAUNCH]: Schema.Literals(Object.values(PRODUCT_BUILD_LAUNCH)),
  [PRODUCT_EVENT_PROPERTY.READY_AFTER]: Schema.Literals(Object.values(PRODUCT_READY_AFTER)),
  [PRODUCT_EVENT_PROPERTY.LAUNCHED_IN]: Schema.Literals(Object.values(PRODUCT_LAUNCHED_IN)),
  [PRODUCT_EVENT_PROPERTY.INBOX_READ]: Schema.Literals(Object.values(PRODUCT_READ_STATE)),
  [PRODUCT_EVENT_PROPERTY.TASKS_READ]: Schema.Literals(Object.values(PRODUCT_READ_STATE)),
  [PRODUCT_EVENT_PROPERTY.WORKSPACES_READ]: Schema.Literals(Object.values(PRODUCT_READ_STATE)),
  [PRODUCT_EVENT_PROPERTY.START_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.STAND_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.OPEN_ORDER]: Schema.Literals(Object.values(PRODUCT_OPEN_ORDER)),
  [PRODUCT_EVENT_PROPERTY.BUSY_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.PAGE_DATA]: Schema.Literals(Object.values(PRODUCT_PAGE_DATA)),
  [PRODUCT_EVENT_PROPERTY.TRANSCRIPT]: Schema.Literals(Object.values(PRODUCT_PAGE_DATA)),
  [PRODUCT_EVENT_PROPERTY.READ_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.SHOWN_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.PAGE_VERSION]: Schema.Literals(Object.values(PRODUCT_PAGE_VERSION)),
  [PRODUCT_EVENT_PROPERTY.PICTURE_FROM]: Schema.Literals(Object.values(PRODUCT_PICTURE_FROM)),
  [PRODUCT_EVENT_PROPERTY.PICTURE_CACHE]: Schema.Literals(Object.values(PRODUCT_PICTURE_CACHE)),
  [PRODUCT_EVENT_PROPERTY.PICTURE_KIND]: Schema.Literals(Object.values(PRODUCT_PICTURE_KIND)),
  [PRODUCT_EVENT_PROPERTY.PICTURE_BYTES]: Schema.Literals(Object.values(PRODUCT_PICTURE_BYTES)),
  [PRODUCT_EVENT_PROPERTY.PICTURE_MEDIA]: Schema.Literals(Object.values(PICTURE_MEDIA)),
  [PRODUCT_EVENT_PROPERTY.PICTURE_FAILURE]: Schema.Literals(Object.values(PICTURE_FAILURE)),
  [PRODUCT_EVENT_PROPERTY.PICTURE_RENEWS]: Schema.Boolean,
  [PRODUCT_EVENT_PROPERTY.PLAYBACK_KIND]: Schema.Literals(Object.values(PLAYBACK_KIND)),
  [PRODUCT_EVENT_PROPERTY.PLAYBACK_PHASE]: Schema.Literals(Object.values(PLAYBACK_PHASE)),
  [PRODUCT_EVENT_PROPERTY.PLAYBACK_FAILURE]: Schema.Literals(Object.values(PICTURE_FAILURE)),
  [PRODUCT_EVENT_PROPERTY.BUFFER_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.STALLS]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.STALL_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.SOURCE_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.DISPLAY_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.LONG_TASKS]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.LONG_TASK_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.COLD_READS]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.COLD_READ_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.LOAD_WINDOW]: Schema.Literals(Object.values(PRODUCT_LOAD_WINDOW)),
  [PRODUCT_EVENT_PROPERTY.KIND]: Schema.Literals(Object.values(PRODUCT_ATTACHMENT_KIND)),
  [PRODUCT_EVENT_PROPERTY.SIZE_BUCKET]: Schema.Literals(Object.values(PRODUCT_ATTACHMENT_SIZE)),
  [PRODUCT_EVENT_PROPERTY.COMPRESS_OUTCOME]: Schema.Literals(
    Object.values(PRODUCT_COMPRESS_OUTCOME),
  ),
  [PRODUCT_EVENT_PROPERTY.COMPRESS_MS]: drawnMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.UPLOAD_OUTCOME]: Schema.Literals(Object.values(PRODUCT_SEND_OUTCOME)),
  [PRODUCT_EVENT_PROPERTY.UPLOAD_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.RETRY_COUNT]: sessionCountSchema,
  [PRODUCT_EVENT_PROPERTY.REFUSAL_REASON]: Schema.Literals(
    Object.values(ATTACHMENT_REFUSAL_REASON),
  ),
  [PRODUCT_EVENT_PROPERTY.TAP_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.PRESSES]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.CHAT_MESSAGES]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.TRANSCRIPT_MESSAGES]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.LONGEST_TASK_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.LONGEST_AFTER]: Schema.Literals(Object.values(PRODUCT_TASK_AFTER)),
  [PRODUCT_EVENT_PROPERTY.TAP_TASK_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.KEY_TASK_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.DELIVERY_TASK_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.AWAY_SECONDS]: elapsedSecondsSchema,
  [PRODUCT_EVENT_PROPERTY.RECONNECT_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.FRESH_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.PULL_REQUEST_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.CHECKS_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.CONVERSATION_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.HEADING_FROM]: Schema.Literals(Object.values(PRODUCT_HEADING_FROM)),
  [PRODUCT_EVENT_PROPERTY.OPENED_FROM]: Schema.Literals(Object.values(PRODUCT_OPENED_FROM)),
  [PRODUCT_EVENT_PROPERTY.LAG_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.PAINT_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.TAPS]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.SCREEN]: screenSchema,
  [PRODUCT_EVENT_PROPERTY.CONTROL]: Schema.Literals(Object.values(PRODUCT_CONTROL)),
  [PRODUCT_EVENT_PROPERTY.LONGEST_LAG_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.KEYS]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.KEY_SURFACE]: Schema.Literals(Object.values(PRODUCT_KEY_SURFACE)),
  [PRODUCT_EVENT_PROPERTY.SCROLL_LIST]: Schema.Literals(Object.values(PRODUCT_SCROLL_LIST)),
  [PRODUCT_EVENT_PROPERTY.HITCH_MS_PER_SECOND]: Schema.Literals(Object.values(PRODUCT_HITCH_RATE)),
  [PRODUCT_EVENT_PROPERTY.SLOW_FRAME_PERCENT]: Schema.Literals(
    Object.values(PRODUCT_SLOW_FRAME_PERCENT),
  ),
  [PRODUCT_EVENT_PROPERTY.LONGEST_HITCH_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.FRAMES]: Schema.Literals(Object.values(PRODUCT_FRAME_COUNT)),
  [PRODUCT_EVENT_PROPERTY.SCROLL_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.MENU_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.KEYBOARD_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.FILE_PROTECTION]: Schema.Literals(Object.values(PRODUCT_FILE_PROTECTION)),
  [PRODUCT_EVENT_PROPERTY.PROTECTED_DATA]: Schema.Literals(Object.values(PRODUCT_PROTECTED_DATA)),
  [PRODUCT_EVENT_PROPERTY.KEPT_OPENED]: Schema.Literals(Object.values(PRODUCT_KEPT_OPENED)),
  [PRODUCT_EVENT_PROPERTY.FAILURE_REASON]: Schema.Literals(
    Object.values(PRODUCT_KEPT_OPEN_FAILURE),
  ),
  [PRODUCT_EVENT_PROPERTY.FALLBACK]: Schema.Literals(Object.values(PRODUCT_KEPT_FALLBACK)),
  [PRODUCT_EVENT_PROPERTY.SETUP_STEP]: Schema.Literals(Object.values(PRODUCT_SETUP_STEP)),
  [PRODUCT_EVENT_PROPERTY.SETUP_OUTCOME]: Schema.Literals(Object.values(PRODUCT_SETUP_OUTCOME)),
  [PRODUCT_EVENT_PROPERTY.SETUP_AUDIENCE]: Schema.Literals(Object.values(PRODUCT_SETUP_AUDIENCE)),
  [PRODUCT_EVENT_PROPERTY.SETUP_WAY]: Schema.Literals(Object.values(PRODUCT_SETUP_WAY)),
  [PRODUCT_EVENT_PROPERTY.PUSH_KIND]: Schema.Literals(Object.values(PRODUCT_PUSH_KIND)),
  [PRODUCT_EVENT_PROPERTY.DROP_SOURCE]: Schema.Literals(Object.values(PRODUCT_DROP_SOURCE)),
  [PRODUCT_EVENT_PROPERTY.DROP_REASON]: Schema.Literals(Object.values(PRODUCT_DROP_REASON)),
  [PRODUCT_EVENT_PROPERTY.PUSH_LAUNCH]: Schema.Literals(Object.values(PRODUCT_PUSH_LAUNCH)),
  [PRODUCT_EVENT_PROPERTY.PUSH_ACTION]: Schema.Literals(Object.values(PRODUCT_PUSH_ACTION)),
  [PRODUCT_EVENT_PROPERTY.PUSH_READY_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.PUSH_STEP]: Schema.Literals(Object.values(PRODUCT_PUSH_STEP)),
  [PRODUCT_EVENT_PROPERTY.PUSH_OUTCOME]: Schema.Literals(Object.values(PRODUCT_PUSH_OUTCOME)),
  [PRODUCT_EVENT_PROPERTY.PUSH_STEP_MS]: openMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.PUSHES_RECEIVED]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.PUSHES_EXPIRED]: loadCountSchema,
  [PRODUCT_EVENT_PROPERTY.DICTATION_OUTCOME]: Schema.Literals(
    Object.values(PRODUCT_DICTATION_OUTCOME),
  ),
  [PRODUCT_EVENT_PROPERTY.TRANSCRIBE_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.OTA_STEP]: Schema.Literals(Object.values(PRODUCT_OTA_STEP)),
  [PRODUCT_EVENT_PROPERTY.OTA_OUTCOME]: Schema.Literals(Object.values(PRODUCT_OTA_OUTCOME)),
  [PRODUCT_EVENT_PROPERTY.OTA_STEP_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.OTA_EMERGENCY_REASON]: Schema.Literals(
    Object.values(PRODUCT_OTA_EMERGENCY_REASON),
  ),
  [PRODUCT_EVENT_PROPERTY.SEND_KIND]: Schema.Literals(Object.values(PRODUCT_SEND_KIND)),
  [PRODUCT_EVENT_PROPERTY.SEND_PHASE]: Schema.Literals(Object.values(PRODUCT_SEND_PHASE)),
  [PRODUCT_EVENT_PROPERTY.SEND_OUTCOME]: Schema.Literals(Object.values(PRODUCT_SEND_OUTCOME)),
  [PRODUCT_EVENT_PROPERTY.SEND_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.JOURNEY]: Schema.Literals(Object.values(PRODUCT_JOURNEY)),
  [PRODUCT_EVENT_PROPERTY.JOURNEY_OUTCOME]: Schema.Literals(Object.values(PRODUCT_SEND_OUTCOME)),
  [PRODUCT_EVENT_PROPERTY.JOURNEY_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.SWITCH_KIND]: Schema.Literals(Object.values(PRODUCT_SWITCH_KIND)),
  [PRODUCT_EVENT_PROPERTY.SWITCH_OUTCOME]: Schema.Literals(Object.values(PRODUCT_SWITCH_OUTCOME)),
  [PRODUCT_EVENT_PROPERTY.SWITCH_MS]: drawnMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.NETWORK_TRANSITION]: Schema.Literals(
    Object.values(PRODUCT_NETWORK_TRANSITION),
  ),
  [PRODUCT_EVENT_PROPERTY.NETWORK_FROM]: networkTypeSchema,
  [PRODUCT_EVENT_PROPERTY.NETWORK_TO]: networkTypeSchema,
  [PRODUCT_EVENT_PROPERTY.ONLINE_RECONNECT_MS]: loadMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.TRANSITION_KIND]: Schema.Literals(Object.values(PRODUCT_TRANSITION_KIND)),
  [PRODUCT_EVENT_PROPERTY.TRANSITION_OUTCOME]: Schema.Literals(
    Object.values(PRODUCT_TRANSITION_OUTCOME),
  ),
  [PRODUCT_EVENT_PROPERTY.TRANSITION_MS]: lagMillisecondsSchema,
  [PRODUCT_EVENT_PROPERTY.NETWORK_TYPE]: networkTypeSchema,
  [PRODUCT_EVENT_PROPERTY.INTERNET_REACHABLE]: Schema.Boolean,
  [PRODUCT_EVENT_PROPERTY.REFUSED_WRITES]: sessionCountSchema,
  [PRODUCT_EVENT_PROPERTY.PALETTE_KIND]: Schema.Literals(Object.values(PRODUCT_PALETTE_KIND)),
  [PRODUCT_EVENT_PROPERTY.PALETTE_FILTER]: Schema.Literals(Object.values(PRODUCT_PALETTE_FILTER)),
  [PRODUCT_EVENT_PROPERTY.MENTION_KIND]: Schema.Literals(Object.values(PRODUCT_MENTION_KIND)),
  [PRODUCT_EVENT_PROPERTY.MENTION_SOURCE]: Schema.Literals(Object.values(PRODUCT_MENTION_SOURCE)),
  [PRODUCT_EVENT_PROPERTY.HAD_QUERY]: Schema.Boolean,
  [PRODUCT_EVENT_PROPERTY.RECOVERED]: Schema.Boolean,
  [PRODUCT_EVENT_PROPERTY.FAILURE_SURFACE]: Schema.Literals(Object.values(FAILURE_SURFACE)),
  [PRODUCT_EVENT_PROPERTY.FAILURE_KIND]: Schema.Literals(Object.values(FAILURE_KIND)),
  [PRODUCT_EVENT_PROPERTY.FAILURE_CODE]: Schema.Literals(SHOWN_FAILURE_CODES),
  [PRODUCT_EVENT_PROPERTY.PROVIDER]: Schema.Literals(Object.values(PROVIDER_KEY_PROVIDER)),
  [PRODUCT_EVENT_PROPERTY.CREDENTIAL_KIND]: Schema.Literals(Object.values(CREDENTIAL_SAVE_KIND)),
  [PRODUCT_EVENT_PROPERTY.REJECTION_STAGE]: Schema.Literals(Object.values(KEY_REJECTION_STAGE)),
  [PRODUCT_EVENT_PROPERTY.REJECTION_REASON]: Schema.Literals(Object.values(PASTED_KEY_REJECTION)),
  [PRODUCT_EVENT_PROPERTY.TIP]: Schema.Literals(Object.values(PRODUCT_TIP)),
  [PRODUCT_EVENT_PROPERTY.TIP_OUTCOME]: Schema.Literals(Object.values(PRODUCT_TIP_OUTCOME)),
} as const satisfies Record<ProductEventProperty, Schema.Top>;

type ProductEventPropertyValue = {
  [Property in ProductEventProperty]: (typeof PRODUCT_EVENT_PROPERTY_SCHEMA)[Property]["Type"];
};

const PRODUCT_EVENT_PROPERTIES = {
  [PRODUCT_EVENT.APP_LAUNCH]: [PRODUCT_EVENT_PROPERTY.APP_VERSION],
  [PRODUCT_EVENT.APP_DAY_ACTIVE]: [PRODUCT_EVENT_PROPERTY.APP_VERSION],
  [PRODUCT_EVENT.ACCOUNT_SIGN_IN]: [],
  [PRODUCT_EVENT.ACCOUNT_ACTION]: [PRODUCT_EVENT_PROPERTY.ACCOUNT_ACTION],
  [PRODUCT_EVENT.ACCOUNT_RENEWAL]: [
    PRODUCT_EVENT_PROPERTY.RENEWAL_OUTCOME,
    PRODUCT_EVENT_PROPERTY.RENEWAL_SECONDS,
  ],
  [PRODUCT_EVENT.ACCOUNT_RETRY]: [PRODUCT_EVENT_PROPERTY.RETRY_OUTCOME],
  [PRODUCT_EVENT.ACCOUNT_FORCED_SIGN_OUT]: [PRODUCT_EVENT_PROPERTY.FORCED_SIGN_OUT_REASON],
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
  [PRODUCT_EVENT.UPDATE_GATE_STEP]: [PRODUCT_EVENT_PROPERTY.UPDATE_GATE_STEP],
  [PRODUCT_EVENT.FEEDBACK_SEND]: [PRODUCT_EVENT_PROPERTY.IMAGE_COUNT],
  [PRODUCT_EVENT.VOICE_PERMISSION]: [PRODUCT_EVENT_PROPERTY.PERMISSION_RESULT],
  [PRODUCT_EVENT.NOTIFICATION_PERMISSION_ASK]: [],
  [PRODUCT_EVENT.NOTIFICATION_PERMISSION_CHANGE]: [
    PRODUCT_EVENT_PROPERTY.PERMISSION_FROM,
    PRODUCT_EVENT_PROPERTY.PERMISSION_TO,
  ],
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
  [PRODUCT_EVENT.APP_FOOTPRINT]: [PRODUCT_EVENT_PROPERTY.FOOTPRINT_MB],
  [PRODUCT_EVENT.APP_MEMORY_WARNING]: [],
  [PRODUCT_EVENT.APP_ERROR_BOUNDARY]: [
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.RECOVERED,
  ],
  [PRODUCT_EVENT.APP_ERROR_RETRY]: [
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.RECOVERED,
  ],
  [PRODUCT_EVENT.FAILURE_SHOWN]: [
    PRODUCT_EVENT_PROPERTY.FAILURE_SURFACE,
    PRODUCT_EVENT_PROPERTY.FAILURE_KIND,
    PRODUCT_EVENT_PROPERTY.FAILURE_CODE,
  ],
  [PRODUCT_EVENT.HOST_PROCESS_LOST]: [PRODUCT_EVENT_PROPERTY.RECOVERED],
  [PRODUCT_EVENT.PANEL_UNRESPONSIVE]: [
    PRODUCT_EVENT_PROPERTY.RECOVERED,
    PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS,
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
  [PRODUCT_EVENT.STEADY_LOAD]: [
    PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS,
    PRODUCT_EVENT_PROPERTY.LONG_TASKS,
    PRODUCT_EVENT_PROPERTY.LONG_TASK_MS,
    PRODUCT_EVENT_PROPERTY.LONGEST_TASK_MS,
    PRODUCT_EVENT_PROPERTY.LONGEST_AFTER,
    PRODUCT_EVENT_PROPERTY.TAP_TASK_MS,
    PRODUCT_EVENT_PROPERTY.KEY_TASK_MS,
    PRODUCT_EVENT_PROPERTY.DELIVERY_TASK_MS,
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
  [PRODUCT_EVENT.PICTURE_FAILED]: [
    PRODUCT_EVENT_PROPERTY.PICTURE_MEDIA,
    PRODUCT_EVENT_PROPERTY.PICTURE_KIND,
    PRODUCT_EVENT_PROPERTY.PICTURE_FAILURE,
    PRODUCT_EVENT_PROPERTY.PICTURE_RENEWS,
  ],
  [PRODUCT_EVENT.PLAYBACK_READY]: [
    PRODUCT_EVENT_PROPERTY.PLAYBACK_KIND,
    PRODUCT_EVENT_PROPERTY.BUFFER_MS,
  ],
  [PRODUCT_EVENT.PLAYBACK_END]: [
    PRODUCT_EVENT_PROPERTY.PLAYBACK_KIND,
    PRODUCT_EVENT_PROPERTY.STALLS,
    PRODUCT_EVENT_PROPERTY.STALL_MS,
  ],
  [PRODUCT_EVENT.PLAYBACK_FAIL]: [
    PRODUCT_EVENT_PROPERTY.PLAYBACK_KIND,
    PRODUCT_EVENT_PROPERTY.PLAYBACK_PHASE,
    PRODUCT_EVENT_PROPERTY.PLAYBACK_FAILURE,
  ],
  [PRODUCT_EVENT.STANDING_DRAWN]: [
    PRODUCT_EVENT_PROPERTY.DRAWN_MS,
    PRODUCT_EVENT_PROPERTY.STANDING_FIELD,
  ],
  [PRODUCT_EVENT.ATTACHMENT_TOO_LARGE]: [
    PRODUCT_EVENT_PROPERTY.KIND,
    PRODUCT_EVENT_PROPERTY.SIZE_BUCKET,
  ],
  [PRODUCT_EVENT.ATTACHMENT_COMPRESS]: [
    PRODUCT_EVENT_PROPERTY.COMPRESS_OUTCOME,
    PRODUCT_EVENT_PROPERTY.COMPRESS_MS,
  ],
  [PRODUCT_EVENT.ATTACHMENT_UPLOAD]: [
    PRODUCT_EVENT_PROPERTY.UPLOAD_OUTCOME,
    PRODUCT_EVENT_PROPERTY.UPLOAD_MS,
    PRODUCT_EVENT_PROPERTY.SIZE_BUCKET,
    PRODUCT_EVENT_PROPERTY.RETRY_COUNT,
  ],
  [PRODUCT_EVENT.ATTACHMENT_REFUSE]: [PRODUCT_EVENT_PROPERTY.REFUSAL_REASON],
  [PRODUCT_EVENT.PULL_REQUEST_DRAWN]: [PRODUCT_EVENT_PROPERTY.HEADING_FROM],
  [PRODUCT_EVENT.TAP_LAG]: [PRODUCT_EVENT_PROPERTY.LAG_MS],
  [PRODUCT_EVENT.TAP_PAINT]: [PRODUCT_EVENT_PROPERTY.PAINT_MS],
  [PRODUCT_EVENT.TAP_REPEAT]: [PRODUCT_EVENT_PROPERTY.TAPS],
  [PRODUCT_EVENT.KEY_LAG]: [
    PRODUCT_EVENT_PROPERTY.KEYS,
    PRODUCT_EVENT_PROPERTY.LAG_MS,
    PRODUCT_EVENT_PROPERTY.LONGEST_LAG_MS,
  ],
  [PRODUCT_EVENT.SCROLL_HITCH]: [
    PRODUCT_EVENT_PROPERTY.SCROLL_LIST,
    PRODUCT_EVENT_PROPERTY.HITCH_MS_PER_SECOND,
    PRODUCT_EVENT_PROPERTY.SLOW_FRAME_PERCENT,
    PRODUCT_EVENT_PROPERTY.LONGEST_HITCH_MS,
    PRODUCT_EVENT_PROPERTY.FRAMES,
    PRODUCT_EVENT_PROPERTY.SCROLL_MS,
  ],
  [PRODUCT_EVENT.MENU_SHOWN]: [PRODUCT_EVENT_PROPERTY.MENU_MS],
  [PRODUCT_EVENT.KEYBOARD_SHOWN]: [PRODUCT_EVENT_PROPERTY.KEYBOARD_MS],
  [PRODUCT_EVENT.KEPT_OPEN]: [PRODUCT_EVENT_PROPERTY.KEPT_OPENED],
  [PRODUCT_EVENT.KEPT_SIZE]: [PRODUCT_EVENT_PROPERTY.KEPT_MB, PRODUCT_EVENT_PROPERTY.EVICTED_KINDS],
  [PRODUCT_EVENT.CLIENT_SWITCH_HELD]: [PRODUCT_EVENT_PROPERTY.QUEUED_WRITES],
  [PRODUCT_EVENT.SYNC_DISCONNECT]: [],
  [PRODUCT_EVENT.SYNC_RECONNECT]: [
    PRODUCT_EVENT_PROPERTY.ATTEMPT,
    PRODUCT_EVENT_PROPERTY.OFFLINE_SECONDS,
  ],
  [PRODUCT_EVENT.SYNC_CATCHUP_FALLBACK]: [PRODUCT_EVENT_PROPERTY.CATCHUP_FALLBACK_REASON],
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
  [PRODUCT_EVENT.CALL_SHARE_START]: [],
  [PRODUCT_EVENT.PUSH_OPEN]: [PRODUCT_EVENT_PROPERTY.PUSH_KIND],
  [PRODUCT_EVENT.OPEN_DROPPED]: [
    PRODUCT_EVENT_PROPERTY.DROP_SOURCE,
    PRODUCT_EVENT_PROPERTY.DROP_REASON,
  ],
  [PRODUCT_EVENT.NAVIGATION_PUSH_DROPPED]: [],
  [PRODUCT_EVENT.PUSH_DEVICE_STEP]: [
    PRODUCT_EVENT_PROPERTY.PUSH_STEP,
    PRODUCT_EVENT_PROPERTY.PUSH_OUTCOME,
    PRODUCT_EVENT_PROPERTY.PUSH_STEP_MS,
  ],
  [PRODUCT_EVENT.PUSH_SERVICE_RUN]: [
    PRODUCT_EVENT_PROPERTY.PUSHES_RECEIVED,
    PRODUCT_EVENT_PROPERTY.PUSHES_EXPIRED,
  ],
  [PRODUCT_EVENT.DICTATION_END]: [PRODUCT_EVENT_PROPERTY.DICTATION_OUTCOME],
  [PRODUCT_EVENT.OTA_STEP]: [PRODUCT_EVENT_PROPERTY.OTA_STEP, PRODUCT_EVENT_PROPERTY.OTA_OUTCOME],
  [PRODUCT_EVENT.SEND_RESULT]: [
    PRODUCT_EVENT_PROPERTY.SEND_KIND,
    PRODUCT_EVENT_PROPERTY.SEND_OUTCOME,
    PRODUCT_EVENT_PROPERTY.SEND_MS,
  ],
  [PRODUCT_EVENT.JOURNEY_END]: [
    PRODUCT_EVENT_PROPERTY.JOURNEY,
    PRODUCT_EVENT_PROPERTY.JOURNEY_OUTCOME,
    PRODUCT_EVENT_PROPERTY.JOURNEY_MS,
  ],
  [PRODUCT_EVENT.SWITCH_END]: [
    PRODUCT_EVENT_PROPERTY.SWITCH_KIND,
    PRODUCT_EVENT_PROPERTY.SWITCH_OUTCOME,
    PRODUCT_EVENT_PROPERTY.SWITCH_MS,
  ],
  [PRODUCT_EVENT.NETWORK_TRANSITION]: [
    PRODUCT_EVENT_PROPERTY.NETWORK_TRANSITION,
    PRODUCT_EVENT_PROPERTY.NETWORK_FROM,
    PRODUCT_EVENT_PROPERTY.NETWORK_TO,
  ],
  [PRODUCT_EVENT.SCREEN_TRANSITION]: [
    PRODUCT_EVENT_PROPERTY.TRANSITION_KIND,
    PRODUCT_EVENT_PROPERTY.TRANSITION_OUTCOME,
    PRODUCT_EVENT_PROPERTY.TRANSITION_MS,
  ],
  [PRODUCT_EVENT.WRITE_OFFLINE_REFUSED]: [PRODUCT_EVENT_PROPERTY.REFUSED_WRITES],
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
  [PRODUCT_EVENT.APP_FOOTPRINT]: [
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID,
    PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS,
  ],
  [PRODUCT_EVENT.APP_MEMORY_WARNING]: [
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID,
    PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS,
  ],
  [PRODUCT_EVENT.REPLY_DRAWN]: [
    PRODUCT_EVENT_PROPERTY.SEND_PHASE,
    PRODUCT_EVENT_PROPERTY.SEND_KIND,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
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
  [PRODUCT_EVENT.APP_ERROR_BOUNDARY]: [
    PRODUCT_EVENT_PROPERTY.SCREEN,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.APP_ERROR_RETRY]: [
    PRODUCT_EVENT_PROPERTY.SCREEN,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.FAILURE_SHOWN]: [PRODUCT_EVENT_PROPERTY.SCREEN, PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.TAB_DRAWN]: [PRODUCT_EVENT_PROPERTY.APP_BUILD, PRODUCT_EVENT_PROPERTY.OPEN_ORDER],
  [PRODUCT_EVENT.LAUNCH_LOAD]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.RESUME_LOAD]: [
    PRODUCT_EVENT_PROPERTY.RECONNECT_MS,
    PRODUCT_EVENT_PROPERTY.FRESH_MS,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.STEADY_LOAD]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.PAGE_SHOWN]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.ATTACHMENT_COMPRESS]: [
    PRODUCT_EVENT_PROPERTY.SIZE_BUCKET,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.ATTACHMENT_UPLOAD]: [
    PRODUCT_EVENT_PROPERTY.KIND,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.ATTACHMENT_REFUSE]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.PULL_REQUEST_DRAWN]: [
    PRODUCT_EVENT_PROPERTY.PULL_REQUEST_MS,
    PRODUCT_EVENT_PROPERTY.CHECKS_MS,
    PRODUCT_EVENT_PROPERTY.CONVERSATION_MS,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.PICTURE_FAILED]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.PLAYBACK_READY]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.PLAYBACK_END]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.PLAYBACK_FAIL]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.PICTURE_SHOWN]: [
    PRODUCT_EVENT_PROPERTY.PICTURE_CACHE,
    PRODUCT_EVENT_PROPERTY.PICTURE_BYTES,
    PRODUCT_EVENT_PROPERTY.SOURCE_MS,
    PRODUCT_EVENT_PROPERTY.DISPLAY_MS,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.TAP_LAG]: [
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID,
    PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS,
    PRODUCT_EVENT_PROPERTY.SCREEN,
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.CONTROL,
  ],
  [PRODUCT_EVENT.TAP_PAINT]: [
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID,
    PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS,
    PRODUCT_EVENT_PROPERTY.SCREEN,
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.CONTROL,
  ],
  [PRODUCT_EVENT.TAP_REPEAT]: [
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID,
    PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS,
    PRODUCT_EVENT_PROPERTY.SCREEN,
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.CONTROL,
  ],
  [PRODUCT_EVENT.KEY_LAG]: [
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID,
    PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS,
    PRODUCT_EVENT_PROPERTY.KEY_SURFACE,
  ],
  [PRODUCT_EVENT.SCROLL_HITCH]: [
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID,
    PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS,
    PRODUCT_EVENT_PROPERTY.SCREEN,
    PRODUCT_EVENT_PROPERTY.SURFACE,
  ],
  [PRODUCT_EVENT.MENU_SHOWN]: [
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.SCREEN,
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.CONTROL,
  ],
  [PRODUCT_EVENT.OPEN_DROPPED]: [
    PRODUCT_EVENT_PROPERTY.PUSH_KIND,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.KEYBOARD_SHOWN]: [
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
    PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID,
    PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS,
    PRODUCT_EVENT_PROPERTY.SCREEN,
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.KEY_SURFACE,
  ],
  [PRODUCT_EVENT.KEPT_OPEN]: [
    PRODUCT_EVENT_PROPERTY.FILE_PROTECTION,
    PRODUCT_EVENT_PROPERTY.PROTECTED_DATA,
    PRODUCT_EVENT_PROPERTY.LAUNCHED_IN,
    PRODUCT_EVENT_PROPERTY.FAILURE_REASON,
    PRODUCT_EVENT_PROPERTY.FALLBACK,
  ],
  [PRODUCT_EVENT.KEPT_SIZE]: [
    PRODUCT_EVENT_PROPERTY.DATABASE_MB,
    PRODUCT_EVENT_PROPERTY.WAL_KB,
    PRODUCT_EVENT_PROPERTY.SHM_KB,
    PRODUCT_EVENT_PROPERTY.CHECKPOINT_MS,
    PRODUCT_EVENT_PROPERTY.CHECKPOINT_OUTCOME,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.SETUP_STEP]: [PRODUCT_EVENT_PROPERTY.SETUP_WAY],
  [PRODUCT_EVENT.NAVIGATION_PUSH_DROPPED]: [
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.UPDATE_GATE_STEP]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.PUSH_SERVICE_RUN]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.PUSH_OPEN]: [
    PRODUCT_EVENT_PROPERTY.PUSH_LAUNCH,
    PRODUCT_EVENT_PROPERTY.PUSH_ACTION,
    PRODUCT_EVENT_PROPERTY.PUSH_READY_MS,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.DICTATION_END]: [PRODUCT_EVENT_PROPERTY.TRANSCRIBE_MS],
  [PRODUCT_EVENT.OTA_STEP]: [
    PRODUCT_EVENT_PROPERTY.OTA_STEP_MS,
    PRODUCT_EVENT_PROPERTY.OTA_EMERGENCY_REASON,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.SEND_RESULT]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.JOURNEY_END]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.SWITCH_END]: [PRODUCT_EVENT_PROPERTY.APP_BUILD],
  [PRODUCT_EVENT.NETWORK_TRANSITION]: [
    PRODUCT_EVENT_PROPERTY.OFFLINE_SECONDS,
    PRODUCT_EVENT_PROPERTY.ONLINE_RECONNECT_MS,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.SCREEN_TRANSITION]: [
    PRODUCT_EVENT_PROPERTY.SCREEN,
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
  [PRODUCT_EVENT.WRITE_OFFLINE_REFUSED]: [
    PRODUCT_EVENT_PROPERTY.NETWORK_TYPE,
    PRODUCT_EVENT_PROPERTY.INTERNET_REACHABLE,
    PRODUCT_EVENT_PROPERTY.SCREEN,
    PRODUCT_EVENT_PROPERTY.SURFACE,
    PRODUCT_EVENT_PROPERTY.APP_BUILD,
  ],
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

export { productEventsAnswerSchema } from "@repo/wire/events";

export const PRODUCT_EVENT_BATCH_LIMIT = 50;

export const PRODUCT_EVENT_MAXIMUM_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function hasOptionalProperties(
  name: ProductEventName,
): name is keyof typeof PRODUCT_EVENT_OPTIONAL_PROPERTIES {
  return Object.hasOwn(PRODUCT_EVENT_OPTIONAL_PROPERTIES, name);
}

function optionalPropertiesOf(name: ProductEventName): readonly ProductEventProperty[] {
  return hasOptionalProperties(name) ? PRODUCT_EVENT_OPTIONAL_PROPERTIES[name] : [];
}

function propertiesSchemaOf(name: ProductEventName) {
  const required: readonly ProductEventProperty[] = PRODUCT_EVENT_PROPERTIES[name];

  const fields: { readonly [property: string]: Schema.Codec<unknown, unknown> } =
    Object.fromEntries([
      ...required.map((property) => [property, PRODUCT_EVENT_PROPERTY_SCHEMA[property]]),
      ...optionalPropertiesOf(name).map((property) => [
        property,
        Schema.optionalKey(PRODUCT_EVENT_PROPERTY_SCHEMA[property]),
      ]),
    ]);

  // SAFETY: each field is filed under its own property's schema, which
  // `Object.fromEntries` widens away.
  const properties = Schema.Struct(fields) as Schema.Codec<ProductEventProperties, WireRecord>;

  return Schema.optional(Schema.Unknown).pipe(
    Schema.decodeTo(properties, {
      decode: SchemaGetter.transformOptional((stated) => {
        // SAFETY: an event is decoded from an `UnparsedWireValue`, so what it files
        // here is one too, erased to `unknown` by `Schema.Unknown`.
        const source = Option.getOrUndefined(stated) as UnparsedWireValue;

        return Option.some(
          isRecord(source)
            ? Record.filter(
                source,
                (value, property) => value !== undefined && Object.hasOwn(fields, property),
              )
            : {},
        );
      }),
      encode: SchemaGetter.passthroughSupertype(),
    }),
  );
}

function productEventSchemaOf(name: ProductEventName) {
  return Schema.Struct({
    name: Schema.Literal(name),
    at: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
    properties: propertiesSchemaOf(name),
  });
}

const productEventSchema = Schema.Union(Object.values(PRODUCT_EVENT).map(productEventSchemaOf));

const decodeProductEvent = Schema.decodeUnknownOption(productEventSchema);

export function productEventFromWire(value: UnparsedWireValue): ProductEvent | undefined {
  return Option.getOrUndefined(decodeProductEvent(value));
}

const decodeProductEventBatch = Schema.decodeUnknownOption(
  Schema.Struct({
    events: Schema.Array(Schema.Unknown).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(PRODUCT_EVENT_BATCH_LIMIT),
    ),
  }),
);

const decodeProductEvents = Schema.decodeUnknownOption(Schema.Array(productEventSchema));

export function productEventBatchFromWire(value: UnparsedWireValue): ProductEventBatch | undefined {
  return decodeProductEventBatch(value).pipe(
    Option.flatMap(({ events }) => decodeProductEvents(events)),
    Option.getOrUndefined,
  );
}

export const PRODUCT_PLATFORM = {
  DESKTOP: "desktop",
  WEB: "web",
  IOS: "ios",
  SERVER: "server",
} as const;

export type ProductPlatform = (typeof PRODUCT_PLATFORM)[keyof typeof PRODUCT_PLATFORM];

export const PRODUCT_RELEASE_ENVIRONMENT = "production";

export type ProductClientPlatform = Exclude<ProductPlatform, typeof PRODUCT_PLATFORM.SERVER>;

export const PRODUCT_EVENT_BUILD_FIELD = {
  APP_VERSION: PRODUCT_EVENT_PROPERTY.APP_VERSION,
  PACKAGED: "packaged",
  PLATFORM: "platform",
  OS: "os",
  OS_ARCH: "os_arch",
} as const;

const productEventMachineFields = {
  [PRODUCT_EVENT_BUILD_FIELD.OS]: Schema.Literals(Object.values(DEVICE_PLATFORM)),
  [PRODUCT_EVENT_BUILD_FIELD.OS_ARCH]: Schema.Literals(Object.values(DEVICE_ARCH)),
};

const productEventMachineSchema = Schema.Struct(productEventMachineFields);

export type ProductEventMachine = typeof productEventMachineSchema.Type;

const decodeProductEventMachine = Schema.decodeUnknownOption(productEventMachineSchema);

export function productEventMachineOf(os: string, arch: string): ProductEventMachine | undefined {
  return Option.getOrUndefined(
    decodeProductEventMachine({
      [PRODUCT_EVENT_BUILD_FIELD.OS]: os,
      [PRODUCT_EVENT_BUILD_FIELD.OS_ARCH]: arch,
    }),
  );
}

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
  [PRODUCT_EVENT_BUILD_FIELD.OS]: Schema.optionalKey(
    productEventMachineFields[PRODUCT_EVENT_BUILD_FIELD.OS],
  ),
  [PRODUCT_EVENT_BUILD_FIELD.OS_ARCH]: Schema.optionalKey(
    productEventMachineFields[PRODUCT_EVENT_BUILD_FIELD.OS_ARCH],
  ),
});

export type ProductEventBuild = typeof ProductEventBuildSchema.Type;

const decodeProductEventBuild = Schema.decodeUnknownOption(ProductEventBuildSchema);

export function productEventBuildFromWire(value: UnparsedWireValue): ProductEventBuild {
  if (!isRecord(value)) return {};

  return Option.getOrElse(decodeProductEventBuild(value.build), () => ({}));
}

const decodeProductEventWorkspace = Schema.decodeUnknownOption(
  Schema.Struct({ workspaceId: Schema.NonEmptyString }),
);

export function productEventWorkspaceFromWire(value: UnparsedWireValue): string | undefined {
  return Option.getOrUndefined(decodeProductEventWorkspace(value))?.workspaceId;
}

export type RecordProductEvent = <Name extends ProductEventName>(
  name: Name,
  properties: ProductEventPropertiesFor<Name>,
) => void;

export type RecordSurfaceEvent = <Name extends ProductSurfaceEventName>(
  name: Name,
  properties: ProductEventPropertiesFor<Name>,
) => void;
