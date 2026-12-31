-- Nothing has declared, read or written "conversation_usage_shares", "conversation_usage_models" or
-- "conversation_usage"."attributed_turns" since 20261231192937_conversation_usage_shares_backfill.
-- Dropping the tables drops their foreign keys to "conversation_usage", which live traffic uses, so all three are
-- locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "conversation_usage", "conversation_usage_shares", "conversation_usage_models" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "conversation_usage_shares";
--> statement-breakpoint
DROP TABLE IF EXISTS "conversation_usage_models";
--> statement-breakpoint
ALTER TABLE "conversation_usage" DROP COLUMN IF EXISTS "attributed_turns";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
