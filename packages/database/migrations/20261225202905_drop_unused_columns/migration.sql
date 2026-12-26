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
			LOCK TABLE "account_provider_key", "agent_wakeup", "automation", "automation_run", "conversations", "live_activity", "turns" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "account_provider_key" DROP COLUMN IF EXISTS "usage_percent", DROP COLUMN IF EXISTS "usage_window_mins", DROP COLUMN IF EXISTS "usage_resets_at";
--> statement-breakpoint
ALTER TABLE "agent_wakeup" DROP COLUMN IF EXISTS "attempts";
--> statement-breakpoint
ALTER TABLE "automation" DROP COLUMN IF EXISTS "slack_delivery";
--> statement-breakpoint
ALTER TABLE "automation_run" DROP COLUMN IF EXISTS "slack_delivered_at";
--> statement-breakpoint
ALTER TABLE "conversations" DROP COLUMN IF EXISTS "expects_completion";
--> statement-breakpoint
ALTER TABLE "live_activity" DROP COLUMN IF EXISTS "swept_at";
--> statement-breakpoint
ALTER TABLE "turns" DROP COLUMN IF EXISTS "snapshot_commit", DROP COLUMN IF EXISTS "snapshot_head", DROP COLUMN IF EXISTS "snapshot_branch";
--> statement-breakpoint
DROP TABLE IF EXISTS "_cleanup_github_repository_dedupe";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
