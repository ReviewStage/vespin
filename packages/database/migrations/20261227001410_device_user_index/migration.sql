-- Every heartbeat sets device.last_seen_at, which device_user_seen indexed, so 0.4% of the table's 6.4M
-- updates were HOT and each one added an entry to every index. A member has a handful of devices, so
-- user_id alone finds them and the sort by last_seen_at happens in memory. fillfactor leaves each page room
-- for the next heartbeat's row version.
-- Measured on a branch of production 2026-12-23: 105 rows in a 416 kB heap, so the build is not worth
-- CONCURRENTLY. The ACCESS EXCLUSIVE lock is taken first under a short lock_timeout of its own, as
-- 20261207204236_agent_user_live does, so heartbeats never queue behind a wait on a long transaction.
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
			LOCK TABLE "device" IN ACCESS EXCLUSIVE MODE;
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
CREATE INDEX IF NOT EXISTS "device_user" ON "device" ("user_id");
--> statement-breakpoint
DROP INDEX IF EXISTS "device_user_seen";
--> statement-breakpoint
ALTER TABLE "device" SET (fillfactor = 70);
