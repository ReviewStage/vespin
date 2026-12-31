-- "conversation_usage"."shares" replaces "conversation_usage_shares" and "conversation_usage_models". Neither table is
-- declared any longer, nor is "conversation_usage"."attributed_turns", but the release before this one still uses all
-- three while this one migrates, so the next release's migration drops them
-- (apps/web/server/README.md, "Dropping a column").
-- The next folder fills the column in its own transaction, so this lock is held only to add it.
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
			LOCK TABLE "conversation_usage" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "conversation_usage" ADD COLUMN "shares" jsonb;
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
