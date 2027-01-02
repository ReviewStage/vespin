-- One way: merge this only once the release that carries agent_queue_columns is live and the one before it serves
-- nothing. No release since declares, reads or writes "agent_queue", whose columns are on "agent". Dropping it drops
-- its foreign key to "agent", so both are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "agent", "agent_queue" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "agent_queue_mirror" ON "agent";
--> statement-breakpoint
DROP TABLE IF EXISTS "agent_queue";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "agent_queue_mirror_from_agent"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "agent_queue_mirror_to_agent"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
