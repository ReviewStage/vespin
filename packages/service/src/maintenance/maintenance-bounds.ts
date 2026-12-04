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
