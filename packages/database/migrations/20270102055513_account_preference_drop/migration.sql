-- Nothing has declared, read or written "account_preference" since 20261231180344_account_preference_to_user_preferences,
-- whose trigger carried the writes of the release before it over to "user"."preferences".
-- Dropping it drops its foreign key to "user", which live traffic uses, so both are locked first,
-- under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "user", "account_preference" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "account_preference_carry_over" ON "account_preference";
--> statement-breakpoint
DROP TABLE IF EXISTS "account_preference";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "account_preference_carry_over"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "account_preference_keys"(jsonb);
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_account_preference"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
