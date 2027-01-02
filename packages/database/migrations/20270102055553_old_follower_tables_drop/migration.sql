-- Nothing has declared, read or written "task_follower" or "agent_follower" since 20261231175701_follower, whose trigger
-- only copied the writes of the release before it. Dropping them drops their foreign keys to "user", "task" and "agent",
-- which live traffic uses, so all five are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "user", "task", "agent", "task_follower", "agent_follower" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "task_follower";
--> statement-breakpoint
DROP TABLE IF EXISTS "agent_follower";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "follower_mirror"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
