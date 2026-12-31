-- Nothing has declared, read or written "task_pin" or "agent_pin" since 20261231174746_user_pin, whose trigger only copied the
-- writes of the release before it. Dropping them drops their foreign keys to "user", "agent" and "task", which live traffic
-- uses, so all of them are locked first, in one statement naming whichever of the two old tables stand, under a short
-- lock_timeout, holding nothing between attempts.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
	old_tables text;
BEGIN
	SELECT string_agg(format('%I', "name"), ', ' ORDER BY "place") INTO old_tables
	FROM unnest(ARRAY['task_pin', 'agent_pin']) WITH ORDINALITY AS "old"("name", "place")
	WHERE to_regclass("name") IS NOT NULL;
	IF old_tables IS NULL THEN
		RETURN;
	END IF;
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			EXECUTE 'LOCK TABLE "user", "agent", "task", ' || old_tables || ' IN ACCESS EXCLUSIVE MODE';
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
DROP TABLE IF EXISTS "task_pin";
--> statement-breakpoint
DROP TABLE IF EXISTS "agent_pin";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "user_pin_mirror"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
