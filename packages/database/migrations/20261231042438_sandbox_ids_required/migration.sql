-- The previous deployment, which serves until this build is promoted, passes no "sandbox_id": "sandbox_identity_link"
-- fills it before the row is checked. The NOT NULLs are left NOT VALID, which already refuses new rows, so the locks
-- are held only a moment; the next folder checks the rows that stand.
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
			LOCK TABLE "agent_sandbox", "agent_session_sandbox", "host_sandbox" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "agent_sandbox" ADD CONSTRAINT "agent_sandbox_sandbox_id_not_null" NOT NULL "sandbox_id" NOT VALID;
--> statement-breakpoint
ALTER TABLE "agent_session_sandbox" ADD CONSTRAINT "agent_session_sandbox_sandbox_id_not_null" NOT NULL "sandbox_id" NOT VALID;
--> statement-breakpoint
ALTER TABLE "host_sandbox" ADD CONSTRAINT "host_sandbox_sandbox_id_not_null" NOT NULL "sandbox_id" NOT VALID;
