export const MAINTENANCE_SWEEP_PATH = "/api/maintenance/sweep";

export const WORKSPACE_DRIVE_CLEANUP_PATH = "/api/maintenance/workspace-drives";

export const MAINTENANCE_PROVIDER_KEYS_REWRAP_PATH = "/api/maintenance/provider-keys-rewrap";

export const CRON_ENVIRONMENT = {
  CRON_SECRET: "CRON_SECRET",
} as const;

export const MAINTENANCE_SWEEP = {
  MAX_DURATION_SECONDS: 300,
  CRONTAB: "* * * * *",
} as const;

export const LATE_CATCH = {
  GRACE_MS: 30_000,
} as const;

export const ATTACHMENT_BLOB_PURGE = {
  TOMBSTONES_PER_SWEEP: 1_000,
  PATHNAMES_PER_DELETE: 100,
} as const;

export const ATTACHMENT_BLOB_BACKFILL = {
  ROWS_PER_SWEEP: 100,
  BYTES_PER_SWEEP: 50_000_000,
  ROWS_AT_ONCE: 4,
} as const;

export const JOURNAL_IMAGE_MOVE = {
  ROWS_PER_SWEEP: 5,
  CLAIM_MILLIS: 2 * MAINTENANCE_SWEEP.MAX_DURATION_SECONDS * 1000,
} as const;

export const TRANSCRIPT_MARK_BACKFILL = {
  SESSIONS_PER_SWEEP: 500,
  ROWS_PER_SWEEP: 20_000,
  ROWS_PER_BATCH: 2_000,
} as const;
