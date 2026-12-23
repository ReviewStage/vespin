import { Duration } from "effect";

export const MAINTENANCE_SWEEP_PATH = "/api/maintenance/sweep";

export const MAINTENANCE_RECONCILE_PATH = "/api/maintenance/reconcile";

export const WORKSPACE_DRIVE_RECONCILE_PATH = "/api/maintenance/workspace-drives";

export const MAINTENANCE_PROVIDER_KEYS_REWRAP_PATH = "/api/maintenance/provider-keys-rewrap";

export const MAINTENANCE_TRANSCRIPT_SECRET_SCRUB_PATH = "/api/maintenance/transcript-secret-scrub";

export const TRANSCRIPT_SECRET_SCRUB = {
  WRITE_PARAMETER: "write",
  WRITE_VALUE: "true",
  CONVERSATIONS_PER_BATCH: 25,
  ROWS_PER_READ: 50,
  CALL_BUDGET_MILLIS: 20_000,
  MAX_CURSOR_CHARS: 1_000_000,
} as const;

export const MAINTENANCE_ORPHANED_DRIVES_PATH = "/api/maintenance/orphaned-drives";

export const MAINTENANCE_ORPHANED_SNAPSHOTS_PATH = "/api/maintenance/orphaned-snapshots";

export const MAINTENANCE_RED_PULL_REQUESTS_PATH = "/api/maintenance/red-pull-requests";

export const MAINTENANCE_RETENTION_PATH = "/api/maintenance/retention";

export const RETENTION = {
  CRONTAB: "17 * * * *",
  MAX_RUNTIME_MINUTES: 5,
  BATCH_PAUSE: Duration.millis(150),
} as const;

export const SESSION_ENTRY_RETENTION = {
  LIVE_FLAG: "SESSION_ENTRY_RETENTION_LIVE",
  KEEP_FOR: Duration.days(14),
  ROWS_PER_BATCH: 2_000,
  ROWS_PER_RUN: 200_000,
  BUDGET: Duration.minutes(3),
} as const;

export const RUNNER_LINE_RETENTION = {
  LIVE_FLAG: "RUNNER_LINE_RETENTION_LIVE",
  KEEP_FOR: Duration.days(30),
  ROWS_PER_BATCH: 500,
  ROWS_PER_RUN: 20_000,
  BUDGET: Duration.seconds(20),
} as const;

export const AGENT_SANDBOX_RETENTION = {
  LIVE_FLAG: "AGENT_SANDBOX_RETENTION_LIVE",
  KEEP_FOR: Duration.days(90),
  ROWS_PER_BATCH: 1_000,
  ROWS_PER_RUN: 20_000,
  BUDGET: Duration.seconds(20),
} as const;

export const AUTOMATION_RUN_RETENTION = {
  LIVE_FLAG: "AUTOMATION_RUN_RETENTION_LIVE",
  KEEP_FOR: Duration.days(90),
  ROWS_PER_BATCH: 500,
  ROWS_PER_RUN: 20_000,
  BUDGET: Duration.seconds(20),
} as const;

export const ORPHANED_DRIVE_SWEEP = {
  DELETE_PARAMETER: "delete",
  DELETE_VALUE: "true",
} as const;

export const ORPHANED_SNAPSHOT_SWEEP = {
  DELETE_PARAMETER: "delete",
  DELETE_VALUE: "true",
  LIMIT_PARAMETER: "limit",
  LIST_CONCURRENCY: 10,
  DELETE_CONCURRENCY: 10,
  ORPHAN_GRACE: Duration.hours(1),
} as const;

export const RED_PULL_REQUEST_SWEEP = {
  CANDIDATES_PER_RUN: 100,
  AGENTS_TRIED_PER_PULL_REQUEST: 2,
  READ_CONCURRENCY: 10,
  READ_BUDGET: Duration.seconds(10),
  CLIENT_KEY: "red-pull-requests",
  KEEP_NOTICES_FOR: Duration.days(7),
} as const;

export const CONFLICTING_PULL_REQUEST_SWEEP = {
  CANDIDATES_PER_RUN: 1_000,
  AGENTS_TRIED_PER_REPOSITORY: 2,
  PULL_REQUESTS_PER_QUERY: 50,
  READ_CONCURRENCY: 4,
  READ_BUDGET: Duration.seconds(15),
  READS_BUDGET: Duration.seconds(120),
} as const;

export const CRON_ENVIRONMENT = {
  CRON_SECRET: "CRON_SECRET",
} as const;

export const MAINTENANCE_SWEEP = {
  MAX_DURATION_SECONDS: 300,
  CRONTAB: "* * * * *",
} as const;

export const MAINTENANCE_RECONCILE = {
  MAX_DURATION_SECONDS: 300,
  CRONTAB: "*/10 * * * *",
  PERIOD: Duration.minutes(10),
  TIMER_GRACE: Duration.minutes(2),
  OVERDUE_PER_KIND: 1_000,
  TURN_QUEUED_FOR: Duration.minutes(2),
  RUN_MARGIN: Duration.seconds(30),
  SYNC_LOG_BUDGET: Duration.seconds(30),
} as const;

export const VERCEL_RETENTION = {
  PREVIEW_DRIVE_TTL: Duration.hours(48),
  PROD_DRIVE_TTL: Duration.hours(24),
  DRIVES_PER_RUN: 25,
  SANDBOX_IDLE_TTL: Duration.hours(24),
  IDLE_SANDBOXES_PER_RUN: 50,
  SESSION_SNAPSHOT_SANDBOXES_PER_RUN: 20,
  SESSION_SNAPSHOTS_PER_RUN: 50,
  LIST_CONCURRENCY: 10,
  SUB_STEP_BUDGET: Duration.seconds(25),
  WORKSPACE_SEED_SWITCH_GRACE: Duration.hours(1),
  WORKSPACE_SEEDS_PER_RUN: 20,
  BASE_SNAPSHOT_KEEP_PER_VCPU: 1,
  BASE_SNAPSHOT_MIN_AGE: Duration.hours(24),
  BASE_SNAPSHOTS_PER_RUN: 20,
  DELETE_CONCURRENCY: 5,
} as const;

export const LATE_CATCH = {
  GRACE_MS: 30_000,
} as const;

export const ATTACHMENT_BLOB_PURGE = {
  TOMBSTONES_PER_SWEEP: 1_000,
  PATHNAMES_PER_DELETE: 100,
  UNNAMED_SESSION_BLOB_MS: 30 * 60 * 1000,
} as const;
