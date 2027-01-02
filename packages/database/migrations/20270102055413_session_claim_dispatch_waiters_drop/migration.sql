-- Nothing has declared, read or written "session_claim" or "dispatch_waiters" since
-- 20261231145428_session_claim_dispatch_waiters_undeclare. Dropping "dispatch_waiters" drops its foreign key to
-- "conversations", which live traffic uses, so all three are locked first, under a short lock_timeout, holding nothing
-- between attempts.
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
			LOCK TABLE "conversations", "dispatch_waiters", "session_claim" IN ACCESS EXCLUSIVE MODE;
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
DROP TABLE IF EXISTS "dispatch_waiters";
--> statement-breakpoint
DROP TABLE IF EXISTS "session_claim";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
