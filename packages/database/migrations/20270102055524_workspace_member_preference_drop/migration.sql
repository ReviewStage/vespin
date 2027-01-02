-- Nothing has declared or read "workspace_member_preference" since 20261231180224_member_preferences_backfill, and only
-- the release before that one wrote it. Dropping it drops its foreign key to "member", which live traffic uses, so both
-- are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "member", "workspace_member_preference" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "workspace_member_preference";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "workspace_member_preference_carry_over"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
