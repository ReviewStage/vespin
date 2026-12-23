-- Contract step of dropping "automation"."paused_reason", whose expand step was
-- 20261016004237_automation_paused_reason_drop: no deployment since declares, reads or writes it. No row of
-- production held a value on 2026-12-23. The lock is taken first with the retry of
-- 20261208202636_attachment_drop_bytea, so no live write queues behind a waiting ALTER; the drop itself
-- only changes the catalog.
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
			LOCK TABLE "automation" IN ACCESS EXCLUSIVE MODE;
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
SET LOCAL lock_timeout = '2s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
ALTER TABLE "automation" DROP COLUMN IF EXISTS "paused_reason";
