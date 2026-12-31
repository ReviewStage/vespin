-- "organization" and "user" are locked too: dropping a table drops its foreign keys to them.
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
			LOCK TABLE "workspace_token_repository", "workspace_unchecked_app_repository", "workspace_repository_setup", "organization", "user" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "workspace_token_repository";
--> statement-breakpoint
DROP TABLE IF EXISTS "workspace_unchecked_app_repository";
--> statement-breakpoint
DROP TABLE IF EXISTS "workspace_repository_setup";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
