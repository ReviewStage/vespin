-- "pull_request_chapters" is declared no longer, and this release reads and writes it nowhere, but the release before it
-- still does while this one migrates, so the table stays. Only its sync triggers go: no declaration renders them now, and
-- without them that release answers new chapters on its next look instead of at once. The next release's migration drops
-- the table (apps/web/server/README.md, "Dropping a column"). That release still uses the table, so its lock is taken first,
-- letting go and backing off between attempts.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "pull_request_chapters" IN ACCESS EXCLUSIVE MODE;
			RETURN;
		EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
			IF clock_timestamp() > deadline THEN
				RAISE;
			END IF;
		END;
		PERFORM pg_sleep(least(0.2 * attempt, 3) * (0.5 + random()));
	END LOOP;
END
$$;
--> statement-breakpoint
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "pull_request_chapters";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "pull_request_chapters";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_pull_request_chapters"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
