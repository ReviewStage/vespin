-- Nothing has declared, read or written "live_activity" since 20261231185237_push_device_live_activity_tokens. Dropping
-- it drops its foreign key to "push_device", which live traffic uses, so both are locked first, under a short
-- lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "push_device" IN ACCESS EXCLUSIVE MODE;
			IF to_regclass('"live_activity"') IS NOT NULL THEN
				LOCK TABLE "live_activity" IN ACCESS EXCLUSIVE MODE;
			END IF;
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
DROP TABLE IF EXISTS "live_activity";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "live_activity_token_mirror"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
