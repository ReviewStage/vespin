import { Duration } from "effect";

export const MAINTENANCE_SWEEP_PATH = "/api/maintenance/sweep";

export const MAINTENANCE_RECONCILE_PATH = "/api/maintenance/reconcile";

export const WORKSPACE_DRIVE_RECONCILE_PATH = "/api/maintenance/workspace-drives";

export const MAINTENANCE_PROVIDER_KEYS_REWRAP_PATH = "/api/maintenance/provider-keys-rewrap";

export const MAINTENANCE_ORPHANED_DRIVES_PATH = "/api/maintenance/orphaned-drives";

export const MAINTENANCE_ORPHANED_SNAPSHOTS_PATH = "/api/maintenance/orphaned-snapshots";

export const MAINTENANCE_VERCEL_ORPHANS_PATH = "/api/maintenance/vercel-orphans";

export const MAINTENANCE_RED_PULL_REQUESTS_PATH = "/api/maintenance/red-pull-requests";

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

export const VERCEL_ORPHAN_SWEEP = {
  SNAPSHOTS_PER_RUN: 50,
  DRIVES_PER_RUN: 50,
  SNAPSHOT_BUDGET: Duration.minutes(8),
  DRIVE_BUDGET: Duration.minutes(3),
} as const;

export const RED_PULL_REQUEST_SWEEP = {
  CANDIDATES_PER_RUN: 100,
  AGENTS_TRIED_PER_PULL_REQUEST: 2,
  READ_CONCURRENCY: 10,
  READ_BUDGET: Duration.seconds(10),
  CLIENT_KEY: "red-pull-requests",
  KEEP_NOTICES_FOR: Duration.days(7),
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

export const LATE_CATCH = {
  GRACE_MS: 30_000,
} as const;

export const ATTACHMENT_BLOB_PURGE = {
  TOMBSTONES_PER_SWEEP: 1_000,
  PATHNAMES_PER_DELETE: 100,
  UNNAMED_SESSION_BLOB_MS: 30 * 60 * 1000,
} as const;
