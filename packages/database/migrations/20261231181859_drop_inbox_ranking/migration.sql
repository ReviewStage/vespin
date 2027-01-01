SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	IF to_regclass('inbox_ranking') IS NULL THEN
		RETURN;
	END IF;
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "inbox_rank", "inbox_ranking" IN ACCESS EXCLUSIVE MODE;
			LOCK TABLE "inbox_item", "user", "agent" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "inbox_rank";
--> statement-breakpoint
DROP TABLE IF EXISTS "inbox_ranking";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_inbox_rank"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_inbox_ranking"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
