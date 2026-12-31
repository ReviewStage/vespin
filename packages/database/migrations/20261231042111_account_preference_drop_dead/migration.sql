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
			LOCK TABLE "account_preference" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "account_preference" DROP COLUMN IF EXISTS "show_tips";
--> statement-breakpoint
ALTER TABLE "account_preference" DROP COLUMN IF EXISTS "slack_notifications";
--> statement-breakpoint
ALTER TABLE "account_preference" DROP COLUMN IF EXISTS "inbox";
--> statement-breakpoint
ALTER TABLE "account_preference" DROP COLUMN IF EXISTS "new_agent_servers_off";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
