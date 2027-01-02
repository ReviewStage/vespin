-- Nothing has declared, read or written "device_login_limit", "host_pairing_guess" or "github_rate_hold" since
-- 20261231145057_redis_rate_limits_undeclare. Dropping them drops their foreign keys to "device" and "user", which live
-- traffic uses, so all five are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "device", "device_login_limit", "github_rate_hold", "host_pairing_guess", "user" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "device_login_limit";
--> statement-breakpoint
DROP TABLE IF EXISTS "host_pairing_guess";
--> statement-breakpoint
DROP TABLE IF EXISTS "github_rate_hold";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
