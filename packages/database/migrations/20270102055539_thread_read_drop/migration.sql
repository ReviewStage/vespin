-- Nothing has declared, read or written "thread_read" since 20261231180117_thread_read_to_read_state, which moved its
-- marks to "read_state". Dropping it drops its foreign keys to "agent" and "user", which live traffic uses, so all
-- three are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "thread_read", "agent", "user" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "thread_read";
--> statement-breakpoint
-- Its trigger went with the table; the function that carried the previous release's marks does not.
DROP FUNCTION IF EXISTS "thread_read_mirror"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
