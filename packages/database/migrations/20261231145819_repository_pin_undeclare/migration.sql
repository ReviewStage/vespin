-- "repository_pin" is declared no longer, so its sync capture goes. The table stays: this release reads and writes it
-- nowhere, but the release before it still does while this one migrates. The next release's migration drops it
-- (apps/web/server/README.md, "Dropping a column"). That release still uses the table, so its lock is taken first, letting go
-- and backing off between attempts.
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
			LOCK TABLE "repository_pin" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_write" ON "repository_pin";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "repository_pin";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_repository_pin"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
