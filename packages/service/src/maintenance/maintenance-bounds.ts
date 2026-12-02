/**
 * The scheduled sweep's bounds, on their own so the modules every function
 * shares can read them without the sweep. `HostedEnvironment` names the cron
 * secret and `function-durations` the sweep's path and cap, and both are
 * inlined into every route's bundle; a value import of the sweep's group
 * from here would carry its graph into every function bundle, since esbuild
 * follows a value import where it would erase a type one. So the constants
 * live in this leaf and the sweep imports them like everyone else.
 */

/** Where Vercel's scheduler calls the sweep, fixed here so its schedule can be checked against it. */
export const MAINTENANCE_SWEEP_PATH = "/api/maintenance/sweep";

/** Where Vercel's scheduler calls the daily workspace drive cleanup (`workspace-drive-cleanup-app.ts`). */
export const WORKSPACE_DRIVE_CLEANUP_PATH = "/api/maintenance/workspace-drives";

/** The rotation's rewrap of every stored provider key (`provider-key-rewrap.ts`), asked by hand under the same secret. */
export const MAINTENANCE_PROVIDER_KEYS_REWRAP_PATH = "/api/maintenance/provider-keys-rewrap";

export const CRON_ENVIRONMENT = {
  /**
   * Vercel sends this as the bearer on every scheduled call once it is set.
   * It guards the maintenance routes alone, the sweep, the workspace drive
   * cleanup, and the rewrap and the schedules' backfill asked by hand.
   */
  CRON_SECRET: "CRON_SECRET",
} as const;

export const MAINTENANCE_SWEEP = {
  /**
   * The function duration the sweep's bundle declares. Note that it is the
   * Fluid default every Start's function runs under rather than the minute
   * the cron calls on, because an agent the sweep starts (an automation's
   * run, a wakeup, a queued message) launches past the sweep's answer under
   * this same bound (`after-response.ts`), and a sandbox can take most of a
   * minute to open: a launch cut off by the bound dies with nothing to say
   * so, and its agent reads as one that never started.
   */
  MAX_DURATION_SECONDS: 300,
  /** The schedule the root `vercel.json` calls the sweep on, which its Sentry monitor expects a check-in against. */
  CRONTAB: "* * * * *",
} as const;

/**
 * The purge of attachments' objects from the Blob store (`attachment-blob-purge.ts`).
 * Note that a delete is free and outside the store's 75 advanced operations
 * a second on Pro, so the bound is the sweep's own minute: ten requests a
 * sweep, one after another, keep well inside it and clear a deleted
 * workspace's thousand objects a minute.
 */
export const ATTACHMENT_BLOB_PURGE = {
  /** How many tombstones one sweep takes at most. */
  TOMBSTONES_PER_SWEEP: 1_000,
  /** How many pathnames one delete request names. */
  PATHNAMES_PER_DELETE: 100,
} as const;

/**
 * The move of attachments kept inline into the Blob store
 * (`attachment-blob-backfill.ts`). Note that a sweep takes at most this
 * many rows or this many bytes, whichever it reaches first, and always one
 * row, moving a few rows at once, so it holds at most a few rows' bytes and
 * leaves the rest of the sweep its minute: a hundred puts, four at a time,
 * keep a batch to seconds and well inside the store's 75 advanced
 * operations a second on Pro. Production's 3.2 GB in about 15,000 rows is
 * about 152 sweeps, each bound by its rows.
 */
export const ATTACHMENT_BLOB_BACKFILL = {
  /** How many rows one sweep moves at most. */
  ROWS_PER_SWEEP: 100,
  /** How many bytes, a row's own and its copy for a phone's, one sweep moves at most. */
  BYTES_PER_SWEEP: 50_000_000,
  /** How many rows move at once, each holding its bytes until its write is done. */
  ROWS_AT_ONCE: 4,
} as const;

/**
 * The one-off move of the journal's images kept as `data:` URLs into Blob
 * (`storage/journal-image-move.ts`). Note that a row is read whole, up to a
 * few MB of base64, and each new picture is written and read back, so a few
 * rows a sweep keep well inside its minute; the 73 rows production queued
 * move in about a quarter of an hour.
 */
export const JOURNAL_IMAGE_MOVE = {
  /** How many queued rows one sweep takes at most. */
  ROWS_PER_SWEEP: 5,
  /** How long a sweep holds the rows it takes: past the longest any sweep may run, so a row is only taken again from one that ended. */
  CLAIM_MILLIS: 2 * MAINTENANCE_SWEEP.MAX_DURATION_SECONDS * 1000,
} as const;

/**
 * The one-off marking of the agents' stored CLI transcript rows from before
 * the resume marks (`@repo/database`'s `markSessionsForResume`). Note that
 * the sweep finds the sessions itself, a probe of the key index each, so
 * production's 3,416 are queued over about seven sweeps; and that a row is
 * read where it is stored and only its mark written, about a second for a
 * batch, so a sweep's worth keeps to seconds of its minute. Production's
 * 3.3 million rows are about 170 sweeps, the sessions appended to latest
 * marked first.
 */
export const TRANSCRIPT_MARK_BACKFILL = {
  /** How many stored sessions one sweep's scan reads at most. */
  SESSIONS_PER_SWEEP: 500,
  /** How many rows one sweep reads at most. */
  ROWS_PER_SWEEP: 20_000,
  /** How many rows one statement reads and marks. */
  ROWS_PER_BATCH: 2_000,
} as const;

/**
 * The making of a Chief of Staff for every member who has none
 * (`agents/chief-of-staff.ts`): the backfill of the members who stood
 * before there were any, and any make a sign-up, an invitation, or a new
 * workspace left undone. Note that each make writes two rows and opens no
 * session, so a sweep's worth takes well under a second; once every member
 * has one, the sweep's read finds none.
 */
export const CHIEF_OF_STAFF_BACKFILL = {
  /** How many members one sweep makes a Chief of Staff for at most. */
  MEMBERS_PER_SWEEP: 50,
  /** How many are made at once. */
  MADE_AT_ONCE: 4,
} as const;
