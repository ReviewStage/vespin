-- Nothing has declared, read or written "agent_runner_lease" or "sandbox_terminal_lease" since
-- 20261231145721_leases_undeclare. Dropping them drops their foreign keys to "agent" and "conversations", which live
-- traffic uses, so all four are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "agent", "conversations", "agent_runner_lease", "sandbox_terminal_lease" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "agent_runner_lease";
--> statement-breakpoint
DROP TABLE IF EXISTS "sandbox_terminal_lease";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
