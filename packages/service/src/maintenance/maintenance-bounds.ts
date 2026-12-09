import { Duration } from "effect";

export const MAINTENANCE_SWEEP_PATH = "/api/maintenance/sweep";

export const MAINTENANCE_RECONCILE_PATH = "/api/maintenance/reconcile";

export const WORKSPACE_DRIVE_RECONCILE_PATH = "/api/maintenance/workspace-drives";

export const MAINTENANCE_PROVIDER_KEYS_REWRAP_PATH = "/api/maintenance/provider-keys-rewrap";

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

export const SESSION_BLOB_BACKFILL = {
  IDS_PER_SWEEP: 20_000,
  BYTES_PER_SWEEP: 30_000_000,
  ENTRIES_AT_ONCE: 4,
  LEASE_MS: (MAINTENANCE_SWEEP.MAX_DURATION_SECONDS + 60) * 1000,
} as const;
