-- Nothing has declared, read or written "comment_thread_read" since 20261231180146_comment_thread_read_undeclare, which
-- copied its rows into "read_state". Dropping it drops its foreign keys to "user" and "description_comment_thread", which
-- live traffic uses, so all three are locked first, under a short lock_timeout, holding nothing between attempts.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	IF to_regclass('comment_thread_read') IS NULL THEN
		RETURN;
	END IF;
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "user", "description_comment_thread", "comment_thread_read" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "comment_thread_read";
--> statement-breakpoint
-- Its trigger went with the table; the function that carried the previous release's marks does not.
DROP FUNCTION IF EXISTS "comment_thread_read_mirror"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
