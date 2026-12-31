-- Nothing has declared, read or written "machine_command_listener" or "machine_command_device_listener" since
-- 20261231145541_machine_listeners_undeclare. Dropping them drops their foreign keys to "user" and "device", which live
-- traffic uses, so all four are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "user", "device", "machine_command_listener", "machine_command_device_listener" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "machine_command_device_listener";
--> statement-breakpoint
DROP TABLE IF EXISTS "machine_command_listener";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
