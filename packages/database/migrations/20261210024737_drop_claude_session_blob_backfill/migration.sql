-- Drop "claude_session_blob_backfill", the cursor of the session-entry blob backfill: the backfill finished
-- and #13958 removed the sweep step that read and wrote it, so nothing reads it now. Its ACCESS EXCLUSIVE
-- lock is taken first, as 20261106235401_drop_withdrawn_lines_index takes its index's: each attempt under a
-- short lock_timeout of its own, backing off holding none between attempts, so nothing queues behind a wait.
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
-- With the lock held, no statement below waits on another; one that does gives up rather than
-- queueing behind it.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
DROP TABLE IF EXISTS "claude_session_blob_backfill";
--> statement-breakpoint
-- SET LOCAL rather than RESET, as 20261106235401 explains: RESET would outlive this transaction and take
-- away the runner's own lock_timeout from every later migration of the run.
SET LOCAL statement_timeout TO DEFAULT;
