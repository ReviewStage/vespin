-- Nothing has declared, read or written "task_number_counter" since 20270101032459_organization_last_task_number, whose trigger
-- numbered the release before it. Dropping the table drops that trigger, and its foreign key to "organization", which live
-- traffic uses, so both are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "organization", "task_number_counter" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "task_number_counter";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "task_number_counter_from_organization"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
