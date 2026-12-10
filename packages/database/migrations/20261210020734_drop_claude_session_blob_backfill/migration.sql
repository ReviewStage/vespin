-- Drop the cursor of the backfill that moved the base64 of older "claude_session_entries" rows into the Blob store.
-- The backfill reached its last pass in production on Dec 10 and the sweep step reading this table leaves with this
-- change. A sweep still running the previous build may hold the row while the deploy rolls over, so the table's
-- ACCESS EXCLUSIVE lock is taken first, as 20261106235401_drop_withdrawn_lines_index takes its table's: each attempt
-- under a short lock_timeout of its own, backing off holding none between attempts.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	IF to_regclass('claude_session_blob_backfill') IS NULL THEN
		RETURN;
	END IF;
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "claude_session_blob_backfill" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "claude_session_blob_backfill";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
