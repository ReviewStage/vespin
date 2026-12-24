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
			LOCK TABLE "inbox_rank", "inbox_ranking", "reply_button", "sandbox_firewall", "sandbox_firewall_clone" IN ACCESS EXCLUSIVE MODE;
			LOCK TABLE "inbox_item", "agent", "user" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "inbox_rank";
--> statement-breakpoint
DROP TABLE IF EXISTS "inbox_ranking";
--> statement-breakpoint
DROP TABLE IF EXISTS "reply_button";
--> statement-breakpoint
DROP TABLE IF EXISTS "sandbox_firewall";
--> statement-breakpoint
DROP TABLE IF EXISTS "sandbox_firewall_clone";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_inbox_rank"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_inbox_ranking"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
