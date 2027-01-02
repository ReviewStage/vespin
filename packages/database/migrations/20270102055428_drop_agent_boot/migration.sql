-- Nothing has declared, read or written "agent_boot" since 20261231180555_agent_boot_state. Dropping it drops its mirror trigger
-- and its foreign key to "agent", which live traffic uses, so both are locked first, under a short lock_timeout, holding nothing
-- between attempts.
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
			LOCK TABLE "agent", "agent_boot" IN ACCESS EXCLUSIVE MODE;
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
-- It takes a row of the table, so the table cannot go before it.
DROP FUNCTION IF EXISTS "agent_boot_state"("agent_boot");
--> statement-breakpoint
DROP TABLE IF EXISTS "agent_boot";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "agent_boot_mirror"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
